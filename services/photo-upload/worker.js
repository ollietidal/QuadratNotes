// QuadratNotes photo upload service (Cloudflare Worker + private R2 bucket).
// POST /upload  photo (JPEG) + meta (JSON) from the app -> stored privately in the bucket:
//                 pending/YYYY-MM-DD/<id>.jpg and .json     looks like a survey photo (or no image check set up)
//                 quarantine/YYYY-MM-DD/<id>.jpg and .json  image check says it doesn't look like one: look before use
//                 unchecked/YYYY-MM-DD/<id>.jpg and .json   image check couldn't run (e.g. free daily limit used up)
// GET  /stats   checked photos per habitat, read from counts.json in the bucket, for Cover calibration
// Safety: size limits, JPEG-only with no hidden photo details, a daily cap on uploads (DAILY_CAP, default 100),
// and an optional automatic image check (Workers AI binding named AI). Nothing is ever shown publicly:
// every photo waits privately until Ollie has looked at it.
// No IP addresses, names or exact locations are stored. Keep Workers logs (observability) switched off.

const HABITATS = ["seagrass", "rocky", "saltmarsh", "mudflat", "custom"];
const MAX_PHOTO = 2.5 * 1024 * 1024;  // app sends ~1600 px JPEGs, well under this
const MAX_META = 20 * 1024;
const NEEDED = 50;                    // photos per habitat before Cover calibration opens it
const DEFAULT_CAP = 100;              // uploads accepted per day (UTC), unless DAILY_CAP is set
const VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const CHECK_PROMPT = "You check photos sent to a coastal survey app. Answer with exactly one word, yes or no. " +
  "Answer yes only if this is a photo of the ground or shore for an ecological survey: for example a quadrat frame " +
  "(square or round) on sand, mud, rock, seaweed, seagrass, saltmarsh plants or shells, or a close view of those. " +
  "Answer no if a person, a face, a body, text or a screenshot is the main subject, if it is indoors, or if it shows " +
  "anything sexual, violent or offensive.";

// Daily cap: one small counter object per day. Not exact under heavy simultaneous use, which is fine for a cap.
async function underDailyCap(env, day) {
  const cap = Math.max(0, Number(env.DAILY_CAP) || DEFAULT_CAP);
  const key = "counters/" + day + ".txt";
  const obj = await env.PHOTOS.get(key);
  const n = obj ? (parseInt(await obj.text(), 10) || 0) : 0;
  if (n >= cap) return false;
  await env.PHOTOS.put(key, String(n + 1), { httpMetadata: { contentType: "text/plain" } });
  return true;
}

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
// Returns { verdict: "yes" | "no" | "error", error? }, or null when there is no AI binding (check off).
// Cloudflare's docs don't pin down how the image must be passed, so the common forms are tried in turn;
// the error text (Cloudflare's, never anything from the photo) is kept so a failure can be diagnosed.
async function imageCheck(env, bytes) {
  if (!env.AI || typeof env.AI.run !== "function") return null;
  const b64 = toBase64(bytes);
  const shapes = [
    { prompt: CHECK_PROMPT, image: Array.from(bytes), max_tokens: 3 },
    { messages: [{ role: "user", content: CHECK_PROMPT }], image: Array.from(bytes), max_tokens: 3 },
    { messages: [{ role: "user", content: CHECK_PROMPT }], image: b64, max_tokens: 3 },
    { messages: [{ role: "user", content: CHECK_PROMPT }], image: "data:image/jpeg;base64," + b64, max_tokens: 3 }
  ];
  const errors = [];
  let agreed = false;
  for (let k = 0; k < shapes.length; k++) {
    try {
      const out = await env.AI.run(VISION_MODEL, shapes[k]);
      const word = String((out && (out.response ?? out.description ?? (out.result && out.result.response))) || "").trim().toLowerCase();
      if (word.startsWith("yes")) return { verdict: "yes", form: k };
      if (word.startsWith("no")) return { verdict: "no", form: k };
      errors.push(k + ": answer " + JSON.stringify(word.slice(0, 40)));
    } catch (e) {
      const msg = String((e && e.message) || e).slice(0, 200);
      // The model needs Meta's licence accepted once per account by sending "agree"; then try this form again.
      if (!agreed && /agree/i.test(msg)) {
        agreed = true;
        try { await env.AI.run(VISION_MODEL, { prompt: "agree" }); } catch (e2) { errors.push("agree: " + String((e2 && e2.message) || e2).slice(0, 120)); }
        k--; continue;
      }
      errors.push(k + ": " + msg);
    }
  }
  return { verdict: "error", error: errors.join(" | ").slice(0, 900) };
}

function cors(req, env) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const origin = req.headers.get("Origin") || "";
  return {
    ok: allowed.includes(origin),
    headers: {
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : (allowed[0] || ""),
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin"
    }
  };
}
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const str = (v, max) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null;
const numIn = (v, lo, hi) => typeof v === "number" && isFinite(v) && v >= lo && v <= hi ? v : null;

// Keep only the fields the app is allowed to send; anything else is dropped.
function cleanMeta(m) {
  if (!m || typeof m !== "object" || m.app !== "QuadratNotes" || m.kind !== "reference-photo") return null;
  if (m.licence !== "CC0-1.0") return null;
  const habitat = HABITATS.includes(m.habitat) ? m.habitat : null;
  if (!habitat) return null;
  const grid = m.grid && typeof m.grid === "object" ? { lat: numIn(m.grid.lat, -90, 90), lon: numIn(m.grid.lon, -180, 180) } : null;
  if (grid && (grid.lat === null || grid.lon === null || grid.lat * 2 % 1 !== 0 || grid.lon * 2 % 1 !== 0)) return null; // must be rounded to 0.5 degrees
  const taxa = Array.isArray(m.taxa) ? m.taxa.slice(0, 60).map(t => ({
    name: str(t && t.name, 120), cover: numIn(t && t.cover, 0, 100), count: numIn(t && t.count, 0, 1e6),
    cls: t && (typeof t.cls === "string" || typeof t.cls === "number") ? str(String(t.cls), 10) : null, layer: str(t && t.layer, 20)
  })).filter(t => t.name) : [];
  return {
    format: 1, appVersion: str(m.appVersion, 20), habitat, template: str(m.template, 80), measure: str(m.measure, 20),
    region: str(m.region, 80), grid, month: /^\d{4}-\d{2}$/.test(m.month || "") ? m.month : null,
    quadratSideCm: numIn(m.quadratSideCm, 1, 1000), quadratAreaM2: numIn(m.quadratAreaM2, 0, 100),
    seagrassCover: numIn(m.seagrassCover, 0, 100), bare: numIn(m.bare, 0, 100), taxa,
    credit: str(m.credit, 60), licence: "CC0-1.0"
  };
}

async function isPlainJpeg(file) {
  const b = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  if (b.length < 4 || b[0] !== 0xFF || b[1] !== 0xD8 || b[2] !== 0xFF) return false;
  // Reject if an EXIF (APP1 "Exif") block is present: the app always re-saves photos without one.
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xFF) break;
    const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xDA) break;                          // start of image data
    if (marker === 0xE1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) return false;
    i += 2 + len;
  }
  return true;
}

async function upload(req, env, c) {
  if (!c.ok) return json({ error: "origin" }, 403, c.headers);
  const len = Number(req.headers.get("Content-Length") || 0);
  if (len > MAX_PHOTO + MAX_META + 4096) return json({ error: "too large" }, 413, c.headers);
  let form;
  try { form = await req.formData(); } catch (e) { return json({ error: "form" }, 400, c.headers); }
  const photo = form.get("photo"), metaText = form.get("meta");
  if (!photo || typeof photo === "string" || photo.size > MAX_PHOTO || photo.size < 1000) return json({ error: "photo" }, 400, c.headers);
  if (typeof metaText !== "string" || metaText.length > MAX_META) return json({ error: "meta" }, 400, c.headers);
  let meta; try { meta = cleanMeta(JSON.parse(metaText)); } catch (e) { meta = null; }
  if (!meta) return json({ error: "meta" }, 400, c.headers);
  if (!(await isPlainJpeg(photo))) return json({ error: "photo type" }, 400, c.headers);
  const day = new Date().toISOString().slice(0, 10);
  if (!(await underDailyCap(env, day))) return json({ error: "daily limit" }, 429, c.headers);
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const check = await imageCheck(env, bytes);
  const verdict = check ? check.verdict : null;
  const folder = verdict === "no" ? "quarantine" : verdict === "error" ? "unchecked" : "pending";
  const id = crypto.randomUUID();
  const key = `${folder}/${day}/${id}`;
  await env.PHOTOS.put(key + ".jpg", bytes, { httpMetadata: { contentType: "image/jpeg" } });
  await env.PHOTOS.put(key + ".json", JSON.stringify({ id, receivedAt: new Date().toISOString(), imageCheck: verdict === null ? "off" : verdict, ...(check && check.error ? { imageCheckError: check.error } : {}), ...(check && check.form !== undefined ? { imageCheckForm: check.form } : {}), ...meta }, null, 1), { httpMetadata: { contentType: "application/json" } });
  // Same answer whatever the check said, so the check can't be probed from outside.
  return json({ ok: true, id }, 201, c.headers);
}

async function stats(env, c) {
  // Counts come from counts.json at the top of the bucket, which Ollie uploads after sorting photos on
  // his computer, e.g. {"seagrass": 12, "rocky": 3, "saltmarsh": 0, "other": 1}. No file = all 0.
  // One small read per visit; no listing of the bucket.
  const counts = { seagrass: 0, rocky: 0, saltmarsh: 0, other: 0, needed: NEEDED };
  const obj = await env.PHOTOS.get("counts.json");
  if (obj) {
    let data = null;
    try { data = JSON.parse(await obj.text()); } catch (e) { data = null; }
    if (data && typeof data === "object") {
      for (const k of ["seagrass", "rocky", "saltmarsh", "other"]) {
        const n = Number(data[k]);
        if (Number.isFinite(n) && n >= 0) counts[k] = Math.min(Math.floor(n), 1e6);
      }
    }
  }
  return json(counts, 200, c.headers);
}


// ---------- Private review page (/review) ----------
// Only works once a secret named REVIEW_KEY is set in Cloudflare. The page itself holds no data: it asks for the
// key once (kept on that device), then lists, shows, downloads, moves and deletes photos through /review/api/*.
const FOLDERS = ["pending", "quarantine", "unchecked"];
function sameKey(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const authed = (req, env) => !!env.REVIEW_KEY && sameKey((req.headers.get("Authorization") || "").replace(/^Bearer /, ""), env.REVIEW_KEY);
const PRIVATE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };
const rjson = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...PRIVATE } });
// A photo's base key looks like pending/2026-12-29/<uuid>; nothing else may be touched through the page.
const okBase = k => typeof k === "string" && /^(pending|quarantine|unchecked)\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}$/.test(k);

async function reviewApi(req, env, url) {
  if (!env.REVIEW_KEY) return rjson({ error: "not found" }, 404);
  if (!authed(req, env)) return rjson({ error: "wrong key" }, 401);
  const op = url.pathname.slice("/review/api/".length);
  if (op === "list" && req.method === "GET") {
    const folder = url.searchParams.get("folder");
    if (!FOLDERS.includes(folder)) return rjson({ error: "folder" }, 400);
    const items = []; let cursor;
    do {
      const page = await env.PHOTOS.list({ prefix: folder + "/", cursor, limit: 1000 });
      page.objects.forEach(o => { if (o.key.endsWith(".jpg")) items.push({ key: o.key.slice(0, -4), size: o.size, uploaded: o.uploaded }); });
      cursor = page.truncated ? page.cursor : null;
    } while (cursor && items.length < 2000);
    items.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
    const shown = items.slice(0, 300);
    await Promise.all(shown.map(async it => { const j = await env.PHOTOS.get(it.key + ".json");
      if (j) { try { it.meta = JSON.parse(await j.text()); } catch (e) {} } }));
    return rjson({ folder, total: items.length, items: shown });
  }
  if (op === "photo" && req.method === "GET") {
    const k = url.searchParams.get("key");
    if (!okBase(k)) return rjson({ error: "key" }, 400);
    const obj = await env.PHOTOS.get(k + (url.searchParams.get("json") ? ".json" : ".jpg"));
    if (!obj) return rjson({ error: "gone" }, 404);
    return new Response(obj.body, { headers: { "Content-Type": url.searchParams.get("json") ? "application/json" : "image/jpeg", ...PRIVATE } });
  }
  if ((op === "delete" || op === "move") && req.method === "POST") {
    let body; try { body = await req.json(); } catch (e) { return rjson({ error: "body" }, 400); }
    const keys = Array.isArray(body.keys) ? body.keys.filter(okBase).slice(0, 500) : [];
    if (op === "delete") { await env.PHOTOS.delete(keys.flatMap(k => [k + ".jpg", k + ".json"])); return rjson({ ok: true, done: keys.length }); }
    const to = body.to; if (!FOLDERS.includes(to)) return rjson({ error: "folder" }, 400);
    let done = 0;
    for (const k of keys) {
      const nk = to + k.slice(k.indexOf("/"));
      if (nk === k) continue;
      const [jpg, js] = await Promise.all([env.PHOTOS.get(k + ".jpg"), env.PHOTOS.get(k + ".json")]);
      if (!jpg) continue;
      await env.PHOTOS.put(nk + ".jpg", await jpg.arrayBuffer(), { httpMetadata: { contentType: "image/jpeg" } });
      if (js) { let m = {}; try { m = JSON.parse(await js.text()); } catch (e) {}
        m.movedBy = "review"; m.movedAt = new Date().toISOString();
        await env.PHOTOS.put(nk + ".json", JSON.stringify(m, null, 1), { httpMetadata: { contentType: "application/json" } }); }
      await env.PHOTOS.delete([k + ".jpg", k + ".json"]); done++;
    }
    return rjson({ ok: true, done });
  }
  return rjson({ error: "not found" }, 404);
}

const REVIEW_HTML = `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>QuadratNotes photo inbox</title>
<style>
:root{--ink:#10181B;--muted:#5b6770;--line:#d9d2b8;--bg:#F7F1DC;--card:#fffdf5;--green:#2D6A4F;--red:#9b2c2c}
*{box-sizing:border-box}body{margin:0;font:16px/1.4 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink)}
header{position:sticky;top:0;background:var(--bg);border-bottom:2px solid var(--ink);padding:10px 14px;z-index:2}
h1{font-size:1.15rem;margin:0 0 8px}.tabs{display:flex;gap:6px;flex-wrap:wrap}
button{font:inherit;min-height:40px;padding:6px 12px;border:2px solid var(--ink);border-radius:20px;background:var(--card);color:var(--ink);cursor:pointer}
button[aria-pressed=true]{background:var(--ink);color:#fff}button.go{background:var(--green);border-color:var(--green);color:#fff}
button.bad{border-color:var(--red);color:var(--red)}button:disabled{opacity:.45;cursor:default}
.bar{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}.muted{color:var(--muted);font-size:.9rem}
main{padding:12px 14px 40px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.card{background:var(--card);border:2px solid var(--line);border-radius:10px;overflow:hidden;position:relative}
.card.sel{border-color:var(--green);box-shadow:0 0 0 2px var(--green)}
.card img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#e7e0c6;cursor:pointer}
.card .info{padding:6px 8px;font-size:.8rem}.card label{position:absolute;top:6px;left:6px;background:#fff;border-radius:6px;padding:4px}
.card input{width:22px;height:22px;margin:0;accent-color:var(--green)}
#login{max-width:420px;margin:40px auto;padding:0 14px}#login input{width:100%;font:inherit;padding:10px;border:2px solid var(--ink);border-radius:8px;margin:8px 0}
dialog{max-width:min(96vw,900px);border:2px solid var(--ink);border-radius:12px;padding:10px}dialog img{max-width:100%;max-height:70vh;display:block;margin:auto}
dialog pre{white-space:pre-wrap;font-size:.8rem;max-height:30vh;overflow:auto;background:#f3eedb;padding:8px;border-radius:6px}
</style></head><body>
<div id="login" hidden><h1>QuadratNotes photo inbox</h1><p class="muted">Enter the review key you set in Cloudflare (REVIEW_KEY). It's kept on this device only.</p>
<input id="key" type="password" autocomplete="current-password" aria-label="Review key"><button class="go" id="enter">Open inbox</button><p id="lerr" class="muted"></p></div>
<div id="app" hidden><header><h1>Photo inbox</h1>
<div class="tabs" role="group" aria-label="Folder"><button data-f="pending" aria-pressed="true">Pending</button><button data-f="quarantine" aria-pressed="false">Quarantine</button><button data-f="unchecked" aria-pressed="false">Unchecked</button></div>
<div class="bar"><button id="all">Select all</button><button class="go" id="dl" disabled>Download</button><button id="keep" disabled>Move to pending</button><button class="bad" id="del" disabled>Delete</button><button id="out">Forget key</button></div>
<div class="bar muted" id="status"></div></header><main><div class="grid" id="grid"></div></main></div>
<dialog id="big"><img id="bigimg" alt=""><pre id="bigmeta"></pre><button id="close">Close</button></dialog>
<script>
(()=>{const $=s=>document.querySelector(s);let KEY="";try{KEY=localStorage.getItem("qn-review-key")||""}catch(e){}
let folder="pending",items=[],sel=new Set(),urls=[];
const api=(p,o={})=>fetch("/review/api/"+p,{...o,headers:{...(o.headers||{}),Authorization:"Bearer "+KEY}});
const status=t=>{$("#status").textContent=t};
function showLogin(m){$("#app").hidden=true;$("#login").hidden=false;$("#lerr").textContent=m||"";$("#key").focus()}
$("#enter").onclick=async()=>{KEY=$("#key").value.trim();const r=await api("list?folder=pending");if(r.status===401){showLogin("That key didn't work.");return}
try{localStorage.setItem("qn-review-key",KEY)}catch(e){}start()};
$("#key").addEventListener("keydown",e=>{if(e.key==="Enter")$("#enter").click()});
$("#out").onclick=()=>{try{localStorage.removeItem("qn-review-key")}catch(e){}KEY="";showLogin()};
document.querySelectorAll(".tabs button").forEach(b=>b.onclick=()=>{folder=b.dataset.f;document.querySelectorAll(".tabs button").forEach(x=>x.setAttribute("aria-pressed",x===b));load()});
function buttons(){const n=sel.size;$("#dl").disabled=!n;$("#del").disabled=!n;$("#keep").disabled=!n||folder==="pending";
$("#dl").textContent=n?"Download "+n+" (zip)":"Download";$("#all").textContent=n&&n===items.length?"Select none":"Select all"}
async function load(){urls.forEach(u=>URL.revokeObjectURL(u));urls=[];sel.clear();$("#grid").innerHTML="";status("Loading…");
const r=await api("list?folder="+folder);if(r.status===401){showLogin("Key no longer accepted.");return}
const d=await r.json();items=d.items||[];status(d.total?d.total+" photo"+(d.total===1?"":"s")+(d.total>items.length?" (newest "+items.length+" shown)":""):"Nothing here.");
items.forEach(it=>{const c=document.createElement("div");c.className="card";const m=it.meta||{};
const lab=document.createElement("label");const cb=document.createElement("input");cb.type="checkbox";cb.setAttribute("aria-label","Select photo");lab.append(cb);
const img=document.createElement("img");img.alt="Shared quadrat photo";img.loading="lazy";
const info=document.createElement("div");info.className="info";
info.textContent=[m.habitat,(m.seagrassCover!=null?m.seagrassCover+"% seagrass":m.bare!=null?m.bare+"% bare":""),(m.taxa||[]).length?(m.taxa.length+" species"):"",String(it.uploaded||"").slice(0,10),m.imageCheck&&m.imageCheck!=="yes"?"check: "+m.imageCheck:""].filter(Boolean).join(" · ");
cb.onchange=()=>{cb.checked?sel.add(it.key):sel.delete(it.key);c.classList.toggle("sel",cb.checked);buttons()};
img.onclick=()=>{$("#bigimg").src=img.src;$("#bigmeta").textContent=JSON.stringify(m,null,1);$("#big").showModal()};
c.append(lab,img,info);$("#grid").append(c);it._cb=cb;
api("photo?key="+encodeURIComponent(it.key)).then(r=>r.ok?r.blob():null).then(b=>{if(b){const u=URL.createObjectURL(b);urls.push(u);img.src=u}})});buttons()}
$("#all").onclick=()=>{const on=!(sel.size&&sel.size===items.length);items.forEach(it=>{it._cb.checked=on;it._cb.onchange()})};
$("#close").onclick=()=>$("#big").close();
async function post(op,extra){const keys=[...sel];const r=await api(op,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({keys,...extra})});return r.ok?(await r.json()).done:0}
$("#del").onclick=async()=>{if(!confirm("Delete "+sel.size+" photo(s) and their details from Cloudflare? This can't be undone."))return;status("Deleting…");const n=await post("delete");status(n+" deleted.");load()};
$("#keep").onclick=async()=>{status("Moving…");const n=await post("move",{to:"pending"});status(n+" moved to pending.");load()};
// Zip without compression (photos are already compressed): CRC-32 + local headers + central directory.
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
function zip(files){const enc=new TextEncoder(),parts=[],cd=[];let off=0;
for(const f of files){const name=enc.encode(f.name),d=f.data,c=crc(d);const h=new DataView(new ArrayBuffer(30));
h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(8,0,true);h.setUint32(14,c,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,name.length,true);
parts.push(new Uint8Array(h.buffer),name,d);const e=new DataView(new ArrayBuffer(46));e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);
e.setUint32(16,c,true);e.setUint32(20,d.length,true);e.setUint32(24,d.length,true);e.setUint16(28,name.length,true);e.setUint32(42,off,true);cd.push(new Uint8Array(e.buffer),name);off+=30+name.length+d.length}
const cdLen=cd.reduce((a,b)=>a+b.length,0),end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,cdLen,true);end.setUint32(16,off,true);
return new Blob([...parts,...cd,new Uint8Array(end.buffer)],{type:"application/zip"})}
$("#dl").onclick=async()=>{const keys=[...sel],files=[];let i=0;
for(const k of keys){status("Fetching "+(++i)+" of "+keys.length+"…");const base=k.split("/").slice(1).join("_");
const [j,p]=await Promise.all([api("photo?json=1&key="+encodeURIComponent(k)),api("photo?key="+encodeURIComponent(k))]);
if(p.ok)files.push({name:folder+"/"+base+".jpg",data:new Uint8Array(await p.arrayBuffer())});if(j.ok)files.push({name:folder+"/"+base+".json",data:new Uint8Array(await j.arrayBuffer())})}
const a=document.createElement("a");a.href=URL.createObjectURL(zip(files));a.download="quadratnotes-photos_"+folder+"_"+new Date().toISOString().slice(0,10)+".zip";document.body.append(a);a.click();a.remove();
status("Downloaded "+keys.length+". Once it's safely on your computer, you can Delete them here.")};
async function start(){$("#login").hidden=true;$("#app").hidden=false;load()}
KEY?start():showLogin()})();
</script></body></html>`;

function reviewPage(env) {
  if (!env.REVIEW_KEY) return new Response("Not found", { status: 404 });
  return new Response(REVIEW_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", ...PRIVATE,
    "Content-Security-Policy": "default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" } });
}

export default {
  async fetch(req, env) {
    const c = cors(req, env);
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: c.headers });
    if (url.pathname === "/upload" && req.method === "POST") return upload(req, env, c);
    if (url.pathname === "/stats" && req.method === "GET") return stats(env, c);
    if (url.pathname === "/review" && req.method === "GET") return reviewPage(env);
    if (url.pathname.startsWith("/review/api/")) return reviewApi(req, env, url);
    return json({ error: "not found" }, 404, c.headers);
  }
};
export { cleanMeta, isPlainJpeg, imageCheck, underDailyCap };

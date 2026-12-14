// QuadratNotes photo upload service (Cloudflare Worker + private R2 bucket).
// POST /upload  photo (JPEG) + meta (JSON) from the app -> stored privately under pending/YYYY-MM-DD/<id>.jpg and .json
// GET  /stats   checked photos per habitat, read from counts.json in the bucket, for Cover calibration
// No IP addresses, names or exact locations are stored. Keep Workers logs (observability) switched off.

const HABITATS = ["seagrass", "rocky", "saltmarsh", "mudflat", "custom"];
const MAX_PHOTO = 2.5 * 1024 * 1024;  // app sends ~1600 px JPEGs, well under this
const MAX_META = 20 * 1024;
const NEEDED = 50;                    // photos per habitat before Cover calibration opens it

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
  const id = crypto.randomUUID();
  const day = new Date().toISOString().slice(0, 10);
  const key = `pending/${day}/${id}`;
  await env.PHOTOS.put(key + ".jpg", photo.stream(), { httpMetadata: { contentType: "image/jpeg" } });
  await env.PHOTOS.put(key + ".json", JSON.stringify({ id, receivedAt: new Date().toISOString(), ...meta }, null, 1), { httpMetadata: { contentType: "application/json" } });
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

export default {
  async fetch(req, env) {
    const c = cors(req, env);
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: c.headers });
    if (url.pathname === "/upload" && req.method === "POST") return upload(req, env, c);
    if (url.pathname === "/stats" && req.method === "GET") return stats(env, c);
    return json({ error: "not found" }, 404, c.headers);
  }
};
export { cleanMeta, isPlainJpeg };

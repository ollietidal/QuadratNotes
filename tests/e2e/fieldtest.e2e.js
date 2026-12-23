// 0.25.0 field-test fixes: pools, What next folding, one-download export (ticks, chosen surveys, backup inside),
// backup reminder cleared by a download with Backup, restore from such a download, map controls, licence line.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const JSZip = require("jszip");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8796);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };
const parse = line => { const out = []; let cur = "", q = false;
  for (const ch of line) { if (q) { if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out; };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", acceptDownloads: true,
    geolocation: { latitude: 50.311, longitude: -4.102, accuracy: 4 }, permissions: ["geolocation"] });
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const tick = vals => page.$$eval("#export-ticks input", (els, v) => els.forEach(i => { i.checked = v.includes(i.value); }), vals);
  const download = async () => { const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }).catch(() => null), page.click("#btn-export")]); return dl; };
  await page.goto("http://localhost:8796/"); await sleep(500);
  check("licence line names the logo as all rights reserved", /logo and habitat artwork are © Oliver R Thomas, all rights reserved/.test(await page.textContent("body")));

  // Rocky survey: pool field
  await page.click("#btn-start-rocky"); await page.fill("#s-site", "Pool Point");
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("rocky: pool field shown, None by default", await page.isVisible("#pool-field") && (await page.getAttribute('.seg[data-name="pool"] button[data-value="none"]', "aria-pressed")) === "true");
  check("rocky: label says rock pool", (await page.textContent("#pool-label")) === "Rock pool or standing water");
  check("old rock pool tick gone", !(await page.$("#f-pool")));
  await page.click('#rk-picker button[data-value="Patella vulgata"]'); await sleep(150);
  await page.locator("#rk-rows .rrow").first().locator("input").fill("3"); await page.fill("#f-bare", "30");
  await page.click('.seg[data-name="pool"] button[data-value="part"]');
  await page.click("#btn-save"); await sleep(700);
  check("pool resets to None for the next quadrat", (await page.getAttribute('.seg[data-name="pool"] button[data-value="none"]', "aria-pressed")) === "true");
  await page.locator("#rk-rows .rrow").first().locator("input").fill("1"); await page.fill("#f-bare", "60");
  await page.click("#btn-save"); await sleep(700);

  // What next opens the first time only
  await page.click('.tabs button[data-tab="data"]'); await sleep(500);
  check("What next open on first look", await page.$eval("#what-next", d => d.open));
  check("backup reminder showing", await page.isVisible("#backup-nudge"));
  // Map controls
  check("map has a scale bar", (await page.$$("#sv-map .leaflet-control-scale-line")).length === 1);
  check("map switch offers street map (satellite first)", (await page.textContent("#sv-map .basemap-switch a")) === "Map");
  await page.click("#sv-map .basemap-switch a"); await sleep(200);
  check("switch flips to Satellite button", (await page.textContent("#sv-map .basemap-switch a")) === "Satellite");
  check("choice remembered", await page.evaluate(() => localStorage.getItem("qn-basemap")) === "street");
  await page.reload(); await sleep(900);
  await page.click('.tabs button[data-tab="data"]'); await sleep(500);
  check("What next folded on second look", !(await page.$eval("#what-next", d => d.open)));
  await page.click("#what-next summary"); await sleep(150);
  check("Show opens it", await page.$eval("#what-next", d => d.open));

  // Saltmarsh survey: pool field too; mudflat: none
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-saltmarsh"); await page.fill("#s-site", "Marsh End");
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("saltmarsh: pool field shown", await page.isVisible("#pool-field") && (await page.textContent("#pool-label")) === "Pool or standing water");
  await page.click("#sm-picker button >> nth=0"); await sleep(150);
  await page.locator("#sm-rows input[type=number]").first().fill("50");
  await page.click('.seg[data-name="pool"] button[data-value="whole"]');
  await page.click("#btn-save"); await sleep(700);
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-seagrass"); await page.fill("#s-site", "Mud Flats");
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("seagrass: pool field shown", await page.isVisible("#pool-field"));

  // Export: choose two surveys, quadrats table only -> one CSV with both and the pool column
  await page.click('.tabs button[data-tab="export"]'); await sleep(400);
  await page.click('.seg[data-name="scope"] button[data-value="choose"]'); await sleep(300);
  const listed = await page.$$eval("#scope-list label", ls => ls.map(l => l.textContent));
  check("survey chooser lists all three surveys", listed.length === 3 && listed.some(t => /Pool Point, .*Rocky shore, 2 quadrats/.test(t)), listed.join(" | "));
  await page.$$eval("#scope-list input", els => els.forEach(i => { i.checked = !/Mud Flats/.test(i.parentElement.textContent); }));
  await tick(["quadrats"]); await page.dispatchEvent("#export-ticks input", "change");
  check("button says .csv for one table", (await page.textContent("#btn-export")) === "Download (.csv)", await page.textContent("#btn-export"));
  let dl = await download();
  const csv = dl ? fs.readFileSync(await dl.path(), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/) : [];
  const H = csv.length ? parse(csv[0]) : [], rows = csv.slice(1).map(parse), c = (r, n) => r[H.indexOf(n)];
  check("combined CSV name", dl && /^2-surveys_/.test(dl.suggestedFilename()), dl && dl.suggestedFilename());
  check("combined CSV has both surveys", new Set(rows.map(r => c(r, "site"))).size === 2 && rows.length === 3, rows.map(r => c(r, "site")).join());
  check("pool column values", rows.map(r => c(r, "pool")).sort().join() === "none,part,whole", rows.map(r => c(r, "pool")).join());
  check("no rock_pool column any more", !H.includes("rock_pool"));

  // Several ticks incl. backup -> one zip with backup folder; reminder cleared
  await page.click('.seg[data-name="scope"] button[data-value="all"]'); await sleep(200);
  await tick(["quadrats", "species", "kml", "backup"]); await page.dispatchEvent("#export-ticks input", "change");
  check("button says .zip for several", (await page.textContent("#btn-export")) === "Download (.zip)");
  dl = await download();
  const zp = path.join(os.tmpdir(), "qn-ft-" + Date.now() + ".zip"); if (dl) await dl.saveAs(zp);
  const zip = dl ? await JSZip.loadAsync(fs.readFileSync(zp)) : { files: {} };
  const names = Object.keys(zip.files);
  check("zip holds tables, KML and backup", names.some(n => /_quadrats\.csv$/.test(n)) && names.some(n => /_species\.csv$/.test(n)) && names.some(n => /_map\.kml$/.test(n)) && names.includes("backup/quadratnotes-backup.json"), names.join(" "));
  check("no GeoJSON when not ticked", !names.some(n => /geojson$/.test(n)));
  await page.click('.tabs button[data-tab="data"]'); await sleep(400);
  check("backup reminder gone after download with Backup", !(await page.isVisible("#backup-nudge")));
  check("ticks remembered", await page.evaluate(() => localStorage.getItem("qn-export-ticks")) === JSON.stringify(["quadrats", "species", "kml", "backup"]));

  // Restore that download on a fresh phone
  const p2 = await ctx.browser().newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" }).then(x => x.newPage());
  p2.on("pageerror", e => errs.push("p2: " + e.message));
  await p2.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await p2.goto("http://localhost:8796/"); await sleep(500);
  await p2.click('.tabs button[data-tab="export"]'); await sleep(300);
  await p2.setInputFiles("#f-restore", zp); await sleep(1500);
  check("restore from an export with a backup inside", /3 surveys|added 3/i.test(await p2.textContent("#restore-result")), await p2.textContent("#restore-result"));

  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails || errs.length ? 1 : 0);
})();

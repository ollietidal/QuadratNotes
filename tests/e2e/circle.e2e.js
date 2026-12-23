// Circular quadrats: set by diameter, area worked out, no square tap-grid, shape and diameter in the CSV.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8794);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", acceptDownloads: true });
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await page.goto("http://localhost:8794/"); await sleep(500);
  await page.click("#btn-start-seagrass"); await sleep(300);
  await page.fill("#s-site", "Hoop Bay");
  await page.click('.seg[data-name="qsize"] button[data-value="circle"]'); await sleep(150);
  check("diameter box shown", await page.isVisible("#s-diam"));
  await page.click('#survey-form button[type="submit"]'); await sleep(400);
  check("asks for the diameter", /diameter/.test(await page.textContent("#toast")), await page.textContent("#toast"));
  await page.fill("#s-diam", "56.4"); await sleep(150);
  check("area worked out", (await page.textContent("#s-diam-area")).includes("0.25 m²"), await page.textContent("#s-diam-area"));
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("square grid hidden", !(await page.isVisible("#grid")));
  check("circle hint shown", await page.isVisible(".circle-only"));
  check("cover label says circular", /circular quadrat, 56.4 cm across, 0.25 m²/.test(await page.textContent("#cover-size")), await page.textContent("#cover-size"));
  await page.fill("#f-cover", "35"); await page.click("text=Z. marina"); await page.click("#btn-save"); await sleep(700);
  const stored = await page.evaluate(() => new Promise(res => { const r = indexedDB.open("quadrat-notebook"); r.onsuccess = () => { const t = r.result.transaction("sessions").objectStore("sessions").getAll(); t.onsuccess = () => res(t.result[0]); }; }));
  check("survey stores shape, diameter and area", stored.quadratShape === "circle" && stored.quadratDiameterCm === 56.4 && Math.abs(stored.quadratAreaM2 - 0.2498) < 0.0002 && !stored.quadratSideCm, JSON.stringify({ s: stored.quadratShape, d: stored.quadratDiameterCm, a: stored.quadratAreaM2, side: stored.quadratSideCm }));
  await page.click('.tabs button[data-tab="export"]'); await sleep(500);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), page.$$eval("#export-ticks input", (els, v) => els.forEach(i => { i.checked = v.includes(i.value); }), ["quadrats"]).then(() => page.click("#btn-export"))]);
  let head = [], row = [];
  const parse = line => { const out = []; let cur = "", q = false;
    for (const ch of line) { if (q) { if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out; };
  if (dl) { const lines = fs.readFileSync(await dl.path(), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/); head = parse(lines[0]); row = parse(lines[1]); }
  const col = n => row[head.indexOf(n)];
  check("CSV: shape circle", col("quadrat_shape") === "circle", col("quadrat_shape"));
  check("CSV: diameter 56.4, no side", col("quadrat_diameter_cm") === "56.4" && !col("quadrat_side_cm"), col("quadrat_diameter_cm") + " / " + col("quadrat_side_cm"));
  check("CSV: area", col("quadrat_area_m2") === "0.2498", col("quadrat_area_m2"));
  // a square survey afterwards still shows the grid
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-seagrass"); await sleep(300);
  await page.fill("#s-site", "Square Bay"); await page.click('.seg[data-name="qsize"] button[data-value="0.25"]');
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("square survey: grid back", await page.isVisible("#grid"));
  check("square survey: no circle hint", !(await page.isVisible(".circle-only")));
  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();

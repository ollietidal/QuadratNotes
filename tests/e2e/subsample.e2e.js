// Sub-sampling: counting part of a quadrat (½, ¼ or 1/25). Scaled figures on screen, remembered per species,
// raw count plus fraction, area and scaled figures in the species CSV. Circles get ½ and ¼ only.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8795);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };
const parse = line => { const out = []; let cur = "", q = false;
  for (const ch of line) { if (q) { if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; }
  out.push(cur); return out; };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", acceptDownloads: true });
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  const spCsv = async () => {
    await page.click('.tabs button[data-tab="export"]'); await sleep(400);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), page.$$eval("#export-ticks input", (els, v) => els.forEach(i => { i.checked = v.includes(i.value); }), ["species"]).then(() => page.click("#btn-export"))]);
    if (!dl) return { head: [], rows: [] };
    const lines = fs.readFileSync(await dl.path(), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    return { head: parse(lines[0]), rows: lines.slice(1).map(parse) };
  };
  await page.goto("http://localhost:8795/"); await sleep(500);

  // Seagrass, 0.25 m² square
  await page.click("#btn-start-seagrass"); await sleep(300);
  await page.fill("#s-site", "Quarter Bay"); await page.click('.seg[data-name="qsize"] button[data-value="0.25"]');
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  check("Counted line shows, Whole by default", await page.isVisible("#shoot-sub select") && (await page.inputValue("#shoot-sub select")) === "");
  const opts = await page.$$eval("#shoot-sub select option", os => os.map(o => o.textContent));
  check("square options", opts.join("|") === "Whole quadrat|Half|A quarter|1 small square (1/25)", opts.join("|"));
  await page.fill("#f-cover", "40"); await page.click("text=Z. marina");
  await page.fill("#f-shoots", "50"); await page.selectOption("#shoot-sub select", "0.25"); await sleep(150);
  check("per quadrat estimate", (await page.textContent("#shoot-sub")).includes("≈ 200 shoots per quadrat"), await page.textContent("#shoot-sub"));
  check("density scaled", (await page.textContent("#density")) === "About 800 shoots per m²", await page.textContent("#density"));
  await page.click("#btn-save"); await sleep(700);
  check("quarter remembered for next quadrat", (await page.inputValue("#shoot-sub select")) === "0.25");
  await page.fill("#f-cover", "10"); await page.fill("#f-shoots", "12"); // species stays selected from Q1
  await page.selectOption("#shoot-sub select", ""); await page.click("#btn-save"); await sleep(700);
  let sp = await spCsv(); let H = sp.head, c = (r, n) => r[H.indexOf(n)];
  const q1 = sp.rows.find(r => c(r, "quadrat") === "1"), q2 = sp.rows.find(r => c(r, "quadrat") === "2");
  check("CSV q1 raw + fraction + area", q1 && c(q1, "shoot_count") === "50" && c(q1, "subsample_fraction") === "0.25" && c(q1, "subsample_area_m2") === "0.0625", q1 && [c(q1, "shoot_count"), c(q1, "subsample_fraction"), c(q1, "subsample_area_m2")].join());
  check("CSV q1 scaled", q1 && c(q1, "shoot_count_per_quadrat") === "200" && c(q1, "shoot_density_m2") === "800", q1 && [c(q1, "shoot_count_per_quadrat"), c(q1, "shoot_density_m2")].join());
  check("CSV q2 whole quadrat", q2 && c(q2, "subsample_fraction") === "" && c(q2, "shoot_count_per_quadrat") === "12" && c(q2, "shoot_density_m2") === "48", q2 && q2.join("|"));
  // Editing q1 brings its quarter back
  await page.click('.tabs button[data-tab="list"]').catch(() => {}); await sleep(300);

  // Rocky shore count
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-rocky"); await sleep(300);
  await page.fill("#s-site", "Barnacle Point"); await page.click('.seg[data-name="qsize"] button[data-value="0.25"]').catch(() => {});
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  await page.click('#rk-picker button[data-value="Patella vulgata"]').catch(async () => { await page.click("#btn-rk-more"); await page.click('#rk-picker button[data-value="Patella vulgata"]'); });
  await sleep(200);
  const row = page.locator("#rk-rows .rrow").first();
  await row.locator("input").fill("30"); await row.locator(".sub-sel").selectOption("0.04"); await sleep(150);
  check("rocky estimate", (await row.locator(".sub-out").textContent()).includes("≈ 750 per quadrat, 3000 per m²"), await row.locator(".sub-out").textContent());
  await page.fill("#f-bare", "20"); await page.click("#btn-save"); await sleep(700);
  sp = await spCsv(); H = sp.head;
  const lim = sp.rows.find(r => c(r, "species") === "Patella vulgata");
  check("CSV rocky count row", lim && c(lim, "count") === "30" && c(lim, "subsample_fraction") === "0.04" && c(lim, "subsample_area_m2") === "0.01" && c(lim, "count_per_quadrat") === "750" && c(lim, "count_density_m2") === "3000", lim && lim.join("|"));

  // Circle: no 1/25 option
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-seagrass"); await sleep(300);
  await page.fill("#s-site", "Hoop Bay"); await page.click('.seg[data-name="qsize"] button[data-value="circle"]'); await page.fill("#s-diam", "56.4");
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  const copts = await page.$$eval("#shoot-sub select option", os => os.map(o => o.textContent));
  check("circle options", copts.join("|") === "Whole quadrat|Half|A quarter", copts.join("|"));
  check("other survey starts at Whole", (await page.inputValue("#shoot-sub select")) === "");

  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails || errs.length ? 1 : 0);
})();

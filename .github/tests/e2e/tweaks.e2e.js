// Small tweaks in 0.23.0: repeated quadrat number warning, remembered surveyor, Bright sun appearance,
// random-point area on the Data map, Copy summary, Remove all examples.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8793);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };
const count = (page, store, filter) => page.evaluate(([store, filter]) => new Promise(res => { const r = indexedDB.open("quadrat-notebook");
  r.onsuccess = () => { const t = r.result.transaction(store).objectStore(store).getAll(); t.onsuccess = () => res(t.result.filter(x => !filter || x[filter]).length); }; }), [store, filter]);

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await page.goto("http://localhost:8793/"); await sleep(500);

  // remembered surveyor + repeated number
  await page.click("#btn-start-seagrass"); await sleep(300);
  await page.fill("#s-site", "Tweak Bay"); await page.fill("#s-surveyor", "OT");
  await page.click('#survey-form button[type="submit"]'); await sleep(1200);
  await page.fill("#f-cover", "20"); await page.click("text=Z. marina"); await page.click("#btn-save"); await sleep(700);
  await page.fill("#f-qnum", "1"); await page.fill("#f-cover", "30"); await page.click("text=Z. marina"); await page.click("#btn-save"); await sleep(600);
  check("warns about a second quadrat 1", /already a quadrat 1/.test(await page.textContent("#toast")), await page.textContent("#toast"));
  check("didn't save it yet", (await count(page, "quadrats")) === 1, await count(page, "quadrats"));
  await page.click("#btn-save"); await sleep(700);
  check("saving again keeps both", (await count(page, "quadrats")) === 2, await count(page, "quadrats"));
  await page.reload(); await sleep(800);
  await page.click('.tabs button[data-tab="home"]'); await page.click("#btn-start-rocky"); await sleep(300);
  check("surveyor filled in from last survey", (await page.inputValue("#s-surveyor")) === "OT", await page.inputValue("#s-surveyor"));

  // Bright sun
  await page.click('.tabs button[data-tab="home"]'); await sleep(200);
  await page.evaluate(() => { const d = document.querySelector("#view-home details"); if (d) d.open = true; });
  await page.click('.seg[data-name="theme"] button[data-value="sun"]'); await sleep(200);
  check("Bright sun applied", (await page.evaluate(() => document.documentElement.dataset.theme)) === "sun");
  await page.reload(); await sleep(600);
  check("Bright sun remembered", (await page.evaluate(() => document.documentElement.dataset.theme)) === "sun");
  check("white background", (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === "rgb(255, 255, 255)");

  // random area on the map, copy summary
  await page.click("#btn-examples"); await page.click('.card-example[data-example="saltmarsh"]'); await sleep(2000);
  check("survey area drawn behind the dots", (await page.$$("#sv-map .leaflet-overlay-pane path")).length === 11, (await page.$$("#sv-map .leaflet-overlay-pane path")).length);
  check("area key shown", (await page.textContent("#sv-legend")).includes("survey area"));
  await page.click("#btn-copy-summary"); await sleep(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  check("summary copied", clip.startsWith("Example saltmarsh survey (made-up data): 10 quadrats"), clip.slice(0, 80));

  // remove all examples
  await page.click('.tabs button[data-tab="home"]'); await sleep(200);
  if (!(await page.isVisible("#example-pick"))) await page.click("#btn-examples");
  await page.click('.card-example[data-example="rocky"]'); await sleep(1500);
  check("two examples loaded", (await count(page, "sessions", "example")) === 2);
  await page.click("#btn-rm-examples"); await sleep(200);
  check("asks to tap again", (await page.textContent("#btn-rm-examples")).includes("Tap again"));
  await page.click("#btn-rm-examples"); await sleep(900);
  check("examples removed", (await count(page, "sessions", "example")) === 0);
  check("real survey kept", (await count(page, "sessions")) >= 1);

  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();

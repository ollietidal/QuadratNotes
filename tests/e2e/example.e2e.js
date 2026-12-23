// "See an example" on each habitat card: loads a finished survey with made-up data, opens it on the Data tab,
// reopens rather than duplicates, exports to CSV, and is kept out of Darwin Core files.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8792);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", acceptDownloads: true });
  const page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await page.goto("http://localhost:8792/"); await sleep(500);
  const want = { seagrass: 12, rocky: 10, saltmarsh: 10, custom: 8 };
  check("four examples offered", (await page.$$(".card-example")).length === 4);
  check("examples tucked away until asked for", !(await page.isVisible("#example-pick")));
  for (const [hab, count] of Object.entries(want)) {
    await page.click('.tabs button[data-tab="home"]'); await sleep(300);
    if (!(await page.isVisible("#example-pick"))) await page.click("#btn-examples");
    await page.click(`.card-example[data-example="${hab}"]`); await sleep(1200);
    check(hab + ": opens on the Data tab", await page.isVisible("#view-data"));
    const rows = await page.$$("#qlist > li");
    check(hab + ": " + count + " quadrats", rows.length === count, rows.length);
    check(hab + ": summary shows numbers", /\d/.test(await page.textContent("#st-mean")), await page.textContent("#st-mean"));
    check(hab + ": says it's made up", (await page.textContent("#view-data")).includes("made-up data"));
    await sleep(600);
    check(hab + ": map shows every quadrat", (await page.$$("#sv-map path.leaflet-interactive")).length === count, (await page.$$("#sv-map path.leaflet-interactive")).length);
    check(hab + ": summary line", (hab === "saltmarsh" ? /quadrats spread over about \d+ m, 14 July 2026/ : /quadrats along \d+ m of transect, 14 July 2026/).test(await page.textContent("#sv-summary")), await page.textContent("#sv-summary"));
    if (hab === "saltmarsh") check("saltmarsh: random points, no transect", !(await page.textContent("#qlist")).includes("T1"));
    check(hab + ": what next (example version)", await page.isVisible("#what-next") && (await page.textContent("#what-next")).includes("With a real survey"));
    check(hab + ": chart drawn", (await page.$$("#sv-chart rect.sv-bar")).length >= (hab === "seagrass" ? 12 : 5), (await page.$$("#sv-chart rect.sv-bar")).length);
    check(hab + ": an i by each figure", (await page.$$(".stat .ex-i:not(.hidden)")).length === 3);
    await page.click('.ex-i[data-ex="stat1"]'); await sleep(200);
    check(hab + ": figure i explains it", await page.isVisible("#ex-stat-info") && /quadrats of/.test(await page.textContent("#ex-stat-info")));
    await page.click('.ex-i[data-ex="stat1"]'); await sleep(200);
    check(hab + ": tapping again closes it", !(await page.isVisible("#ex-stat-info")));
    await page.click('.ex-i[data-ex="list"]'); await sleep(200);
    check(hab + ": row i explains the rows", await page.isVisible("#ex-list-info") && (await page.textContent("#ex-list-info")).includes(hab === "saltmarsh" ? "random points were visited" : "Transect T1"));
  }
  // a second tap reopens rather than adding another
  await page.click('.tabs button[data-tab="home"]'); await sleep(300);
  if (!(await page.isVisible("#example-pick"))) await page.click("#btn-examples");
  await page.click('.card-example[data-example="rocky"]'); await sleep(900);
  const n = await page.evaluate(() => new Promise(res => { const r = indexedDB.open("quadrat-notebook"); r.onsuccess = () => { const t = r.result.transaction("sessions").objectStore("sessions").getAll(); t.onsuccess = () => res(t.result.filter(s => s.example).length); }; r.onerror = () => res(-1); }));
  check("one example per habitat", n === 4, n);
  // exports: CSV works, Darwin Core leaves it out
  await page.click('.tabs button[data-tab="export"]'); await sleep(500);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }).catch(() => null), page.$$eval("#export-ticks input", (els, v) => els.forEach(i => { i.checked = v.includes(i.value); }), ["quadrats"]).then(() => page.click("#btn-export"))]);
  let csvRows = 0;
  if (dl) { const p = await dl.path(); csvRows = fs.readFileSync(p, "utf8").trim().split(/\r?\n/).length - 1; }
  check("CSV export has the 10 rocky quadrats", csvRows === 10, csvRows);
  await page.$$eval("#export-ticks input", (els, v) => els.forEach(i => { i.checked = v.includes(i.value); }), ["dwc"]).then(() => page.click("#btn-export")); await sleep(800);
  const t = await page.textContent("#toast");
  check("Darwin Core leaves the example out", /made-up data/.test(t), t);
  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();

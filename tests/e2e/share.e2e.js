// Share as a reference photo, and Cover calibration. The photo service is faked with page.route,
// so nothing is ever sent anywhere. Checks: hidden when no service address is set; the Share
// button only appears on saved photos; the review lists what is sent; Send waits for the CC0
// tick; the upload carries only rounded location, no site or surveyor, and a JPEG with no
// EXIF block; Cover calibration shows the counts.
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = process.env.QN_ROOT || path.resolve(__dirname, "../..");
const SERVICE = "https://photos.test";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
let withService = true;
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    if (f.endsWith("index.html")) d = Buffer.from(d.toString().replace(/photoShareUrl: "[^"]*"/, 'photoShareUrl: "' + (withService ? SERVICE : "") + '"'));
    r.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); }); }).listen(8791);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (label, ok, extra) => { if (!ok) fails++; console.log((ok ? "  ok   " : "  FAIL ") + label + (extra !== undefined ? ": " + extra : "")); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  // 1. No service address: nothing about sharing shows
  withService = false;
  let ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  let page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  await page.goto("http://localhost:8791/"); await sleep(400);
  check("Cover calibration link hidden without a service", await page.$eval("#cover-link-wrap", e => e.classList.contains("hidden")));
  await ctx.close();

  // 2. With a (fake) service
  withService = true;
  ctx = await b.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude: 52.8712345, longitude: -4.6123456, accuracy: 3.5 }, permissions: ["geolocation"], serviceWorkers: "block" });
  page = await ctx.newPage(); page.on("pageerror", e => errs.push(e.message));
  // Act like Safari on iPhone, whose JPEG encoder adds its own EXIF block: the app must strip it before sending.
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
      orig.call(this, async blob => {
        if (!blob || type !== "image/jpeg") return cb(blob);
        const b = new Uint8Array(await blob.arrayBuffer());
        const body = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4D, 0x4D, 0, 0x2A, 0, 0, 0, 8, 0, 0], len = body.length + 2;
        cb(new Blob([b.subarray(0, 2), new Uint8Array([0xFF, 0xE1, len >> 8, len & 255, ...body]), b.subarray(2)], { type: "image/jpeg" }));
      }, type, q);
    };
  });
  let posted = null;
  await page.route(SERVICE + "/**", async route => {
    const req = route.request();
    if (req.url().endsWith("/upload")) { posted = req.postDataBuffer(); return route.fulfill({ status: 201, contentType: "application/json", body: '{"ok":true,"id":"x"}' }); }
    if (req.url().endsWith("/stats")) return route.fulfill({ status: 200, contentType: "application/json", body: '{"seagrass":12,"rocky":3,"saltmarsh":0,"other":1,"needed":50}' });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto("http://localhost:8791/"); await sleep(400);
  check("Cover calibration link switched on with a service", await page.$eval("#cover-link-wrap", e => !e.classList.contains("hidden")));
  await page.click("#btn-start-seagrass"); await page.fill("#s-site", "Secret Bay"); await page.fill("#s-surveyor", "Jo Bloggs").catch(() => {});
  await page.click('#survey-form button[type="submit"]'); await sleep(1500);
  await page.fill("#f-cover", "40"); await page.click("text=Z. marina");
  await page.setInputFiles("#f-camera", ROOT + "/docs/social-preview.jpg"); await sleep(800);
  check("no Share button on an unsaved photo", (await page.$$("#photos .thumb-wrap")).length === 0);
  await page.click("#btn-save"); await sleep(700);
  check("after saving, offered to share the photo", await page.isVisible("#share-nudge"));
  await page.click("#btn-sn-later"); await sleep(200);
  check("Not now hides the offer", !(await page.isVisible("#share-nudge")));
  await page.fill("#f-cover", "10"); await page.setInputFiles("#f-camera", ROOT + "/docs/social-preview.jpg"); await sleep(800);
  await page.click("#btn-save"); await sleep(700);
  check("only offered once per survey", !(await page.isVisible("#share-nudge")));
  // A photo picked from the gallery can't be shared (safety), so it isn't counted on the Export tab below.
  await page.fill("#f-cover", "20"); await page.setInputFiles("#f-gallery", ROOT + "/docs/social-preview.jpg"); await sleep(800);
  await page.click("#btn-save"); await sleep(700);
  await page.click('.tabs button[data-tab="data"]'); await sleep(400);
  check("real survey: summary line", /^3 quadrats/.test(await page.textContent("#sv-summary")), await page.textContent("#sv-summary"));
  check("real survey: what next lists back up, export, share", /Back it up[\s\S]*Get the data out[\s\S]*Share the records/.test(await page.textContent("#what-next")));
  await page.click('#what-next button:has-text("Data sharing options")'); await sleep(500);
  check("what next takes you to Data sharing options", await page.isVisible("#view-export") && await page.isVisible("#h-datashare"),
    JSON.stringify(await page.evaluate(() => ({ exp: !document.querySelector("#view-export").classList.contains("hidden"), open: document.querySelector(".more-formats").open, share: !!document.querySelector("#h-share") }))));
  await page.click('.tabs button[data-tab="data"]'); await sleep(400);
  await page.click("#qlist li button"); await sleep(800);
  const shareBtns = await page.$$('#photos .thumb-wrap button.linkish');
  check("Share button on the saved photo", shareBtns.length === 1);
  await shareBtns[0].click(); await sleep(400);
  check("share screen open", await page.isVisible("#view-share"));
  const rows = await page.$$eval("#sh-list .sh-row", rs => rs.map(r => r.children[0].textContent + ": " + r.children[1].textContent));
  console.log("  what's sent:\n    " + rows.join("\n    "));
  check("lists species and cover", rows.some(r => /Zostera marina 40%/.test(r)) && rows.some(r => /Your cover estimate: 40%/.test(r)));
  check("Send waits for the CC0 tick", await page.isDisabled("#btn-sh-send"));
  await page.fill("#sh-credit", "  JB  ");
  await page.check("#sh-ok");
  check("Send enabled after the tick", !(await page.isDisabled("#btn-sh-send")));
  await page.click("#btn-sh-send"); await sleep(1200);
  check("thank-you shown", await page.isVisible("#sh-done"));
  check("upload sent", !!posted);
  if (posted) {
    const raw = posted.toString("latin1");
    const metaText = (raw.match(/name="meta"\r\n\r\n([\s\S]*?)\r\n--/) || [])[1] || "";
    const meta = JSON.parse(metaText || "{}");
    console.log("  meta:", JSON.stringify(meta));
    check("location rounded to 0.5 degrees", meta.grid && meta.grid.lat === 53 && meta.grid.lon === -4.5, JSON.stringify(meta.grid));
    check("no site or surveyor sent", !/Secret Bay|Jo Bloggs/.test(raw));
    check("credit trimmed", meta.credit === "JB");
    check("CC0 recorded", meta.licence === "CC0-1.0");
    const start = posted.indexOf(Buffer.from([0xFF, 0xD8, 0xFF]));
    const jpg = posted.subarray(start, start + 65536);
    let hasExif = false;
    for (let i = 2; i + 9 < jpg.length;) { if (jpg[i] !== 0xFF) break; const m = jpg[i + 1], len = (jpg[i + 2] << 8) | jpg[i + 3]; if (m === 0xDA) break; if (m === 0xE1 && jpg.subarray(i + 4, i + 8).toString() === "Exif") hasExif = true; i += 2 + len; }
    check("photo is a JPEG without EXIF, even when the phone adds one", start >= 0 && !hasExif);
  }
  await page.click("#btn-sh-cover"); await sleep(800);
  const bars = await page.$$eval("#cv-bars .cv-bar", bs => bs.map(x => x.querySelector("strong").textContent + " " + x.querySelector("span").textContent));
  console.log("  cover check:", bars.join(" | "));
  check("Cover calibration shows counts", bars.includes("Seagrass 12 of 50 photos") && bars.includes("Other habitats 1 of 50 photos"));
  await page.click("#btn-cv-back"); await sleep(300);
  check("Back returns to the quadrat", await page.isVisible("#view-record"));
  check("shared photo marked on the quadrat", (await page.textContent("#photos .thumb-wrap button.linkish")).includes("Shared"));
  await page.click("#btn-cancel-edit"); await sleep(400);
  await page.click('.tabs button[data-tab="export"]'); await sleep(600);
  check("Export tab offers photos to share", await page.isVisible("#ex-share") && (await page.$$("#ex-photos .ex-photo")).length === 2);
  check("one marked as shared", (await page.$$("#ex-photos .ex-tick")).length === 1);
  const unshared = await page.$('#ex-photos .ex-photo:not(:has(.ex-tick))');
  await unshared.click(); await sleep(500);
  check("share screen opens from Export", await page.isVisible("#view-share"));
  await page.click("#btn-sh-cancel"); await sleep(400);
  check("Cancel returns to Export", await page.isVisible("#view-export"));

  console.log(fails ? fails + " checks failed" : "ALL PASSED");
  console.log("errors:", errs.length ? errs : "none");
  await b.close(); srv.close(); process.exit(fails ? 1 : 0);
})();

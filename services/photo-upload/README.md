# Photo upload service (Cover calibration)

A tiny Cloudflare Worker that receives photos people choose to share from the app
("Share as a reference photo") and keeps them in a private R2 storage bucket. It also
tells the app how many approved photos each habitat has, for the Cover calibration
"Coming soon" screen.

- `POST /upload`: one JPEG plus its details, from the app only. Saved as
  `pending/YYYY-MM-DD/<id>.jpg` and `<id>.json` in the bucket.
- `GET /stats`: number of checked photos per habitat (`seagrass`, `rocky`,
  `saltmarsh`, `other`), read from `counts.json` in the bucket, and how many are `needed` (50).

What it refuses: photos that still contain hidden camera or location details (EXIF),
uploads from other websites, uploads without the CC0 agreement, exact locations (the app
rounds to 0.5°), anything over 2.5 MB. Any field the app isn't meant to send is dropped.
It stores no IP addresses or names. Credit is only stored if the person typed one.

Cost: Cloudflare's free tier (Workers 100,000 requests a day; R2 10 GB of storage a month).

## Setting it up (about 15 minutes, all in the Cloudflare website)

1. Make a free account at dash.cloudflare.com (your own name, as for the ICO registration).
2. **R2 storage:** R2 Object Storage → Create bucket → name `quadratnotes-photos`.
   Under location, choose **Specify jurisdiction → European Union (EU)**, so photos are
   stored in the EU (this can't be changed later). Leave public access **off**.
3. **Worker:** Workers & Pages → Create → Worker → name `quadratnotes-photos` → Deploy.
   Then Edit code: replace everything with the contents of `worker.js` → Deploy.
4. **Connect the bucket:** the Worker → Settings → Bindings → Add → R2 bucket →
   variable name `PHOTOS`, bucket `quadratnotes-photos` (the EU one).
5. **Allowed website:** Settings → Variables and secrets → Add → type Text, name
   `ALLOWED_ORIGINS`, value `https://quadratnotes.com,https://www.quadratnotes.com`.
6. **No logs:** Settings → Observability → turn Workers Logs **off**.
7. Copy the Worker's address (like `https://quadratnotes-photos.<your-name>.workers.dev`)
   and put it in `APP_CONFIG.photoShareUrl` in `index.html`. Until that's filled in, the
   app hides photo sharing and Cover calibration completely.
8. Check: open `<address>/stats` in a browser. It should show all zeros and `"needed":50`.

(Alternative for later: `npx wrangler deploy` from this folder uses `wrangler.toml`.)

### Photo inbox page (review without the Cloudflare dashboard)

Open `https://quadratnotes-photos.quadratnotes.workers.dev/review` on your phone or Mac. It shows
pending / quarantine / unchecked photos as thumbnails; tap one for full size and its details. Tick
photos to **Download** them as one zip (photo + .json), **Move to pending** (a good photo wrongly
quarantined) or **Delete** them. Workflow: download, check the zip is safely on your computer, then
delete them here.

Setup, once: Worker → Settings → Variables and Secrets → Add → type **Secret**, name `REVIEW_KEY`,
value a long password (20+ characters; let your password manager make one) → Deploy. The page asks
for it once per device and keeps it there ("Forget key" removes it). Without `REVIEW_KEY` the page
doesn't exist (404). The page can only touch photos in those three folders, never `counts.json`.

### Safety settings (added in app 0.25.0)

These are in the Worker code; two need switching on in Cloudflare.

1. **Daily cap (on by default).** The Worker accepts up to 100 photos a day (counted in small
   `counters/` files in the bucket) and turns the rest away politely. To change the number:
   Worker → Settings → Variables and Secrets → Add → Text, name `DAILY_CAP`, value e.g. `50`.
2. **Size and type checks (always on).** JPEG only, 1 KB to 2.5 MB, and it must have been
   re-saved by the app (no hidden photo details).
3. **Automatic image check (switch on once).** Worker → Settings → Bindings → Add → Workers AI,
   variable name `AI` → Deploy. The Worker then asks Cloudflare's Llama 3.2 Vision model whether
   each photo looks like a survey photo of the ground or shore (no people, no screenshots,
   nothing offensive). The first time, the Worker accepts Meta's licence for the model by itself.
   Photos it's happy with go to `pending/`, doubtful ones to `quarantine/`, and if the check
   couldn't run (for example the free daily allowance of 10,000 "neurons" is used up) to
   `unchecked/`. The app gets the same answer either way. Without the binding, everything goes to
   `pending/` as before. It's a filter, not a guarantee: you still look at every photo.
   Each photo's `.json` records `imageCheck` (yes / no / error / off); when the check couldn't run,
   `imageCheckError` holds Cloudflare's error message (nothing from the photo) to help diagnose it.
   Tested 29 Dec 2026: a sofa cushion went to `quarantine/`.
4. **In the app:** only photos taken with the app's camera button, on a saved quadrat with
   cover or species recorded, can be shared. Photos picked from the phone's gallery can't.

## Reviewing photos

Cloudflare is just the **inbox**. Each share arrives in `pending/YYYY-MM-DD/` (or `quarantine/` or
`unchecked/`, see Safety settings; open those with care) as a pair with the
same name: `<id>.jpg` (the photo) and `<id>.json` (what the person sent: habitat, species, their
cover estimate, quadrat size, region, rounded location, month, credit, CC0). Cloudflare lists the
`.json` as "application".

Every week or two: download each pair to your computer, then **delete it from R2**. Sort, score
and keep everything on your computer. R2 stays nearly empty.

- **Keep** (a real quadrat, no people, nothing that identifies a protected site): file both files
  under `approved/<habitat>/` on your computer (habitat = `seagrass`, `rocky`, `saltmarsh`,
  `mudflat` or `custom`).
- **Reject:** delete both files.

### Updating the Cover calibration counts

The progress bars in the app come from a small file, `counts.json`, at the top of the bucket
(not in a folder). After sorting a batch, upload a new one (same name, it replaces the old):

```
{"seagrass": 12, "rocky": 3, "saltmarsh": 0, "other": 1}
```

`other` = mudflat + custom. Count only photos you've checked and kept. No file means all 0.
The manifest script can write this file for you later.

### Folder layout (on your computer)

```
reference-photos/approved/<habitat>/<id>.jpg         checked photos
reference-photos/approved/<habitat>/<id>.json        what the person sent: never edit it
reference-photos/approved/<habitat>/<id>.score.json  your scoring, added later
```

- Folders by **habitat only**. Species, region, quadrat size and month are in the `.json`.
- Never change the original `.json`. The gap between the person's estimate and your verified
  score is data on observer error.
- Back the folder up. Later, a `manifest.csv` built from all the `.json` files (one row per photo)
  for filtering in R.

### Scoring (verified photos, and training data for a future cover estimator)

Score with **points, not just a number**: mark the four corners of the quadrat frame so the
photo can be straightened, then label 100 points on a grid (seagrass, bare, algae, …) and save
each point's label and position. The cover percentage comes from the points, and the labelled
points are exactly what an automatic cover estimator would learn from (the approach CoralNet
uses for reef photos). `<id>.score.json` holds: the corners, the points and their labels, the
verified cover per class, the scorer and the date.

A small scoring page that runs on your computer against this folder is planned for when
photos start arriving. Training an estimator happens off Cloudflare (laptop, Google Colab or
CoralNet); a finished model would run inside the app on the phone, so it works offline and no
photo has to leave the phone. Rough start: a few hundred scored photos per habitat from
different sites, light and phones; when testing, keep whole sites out of the training set.

## If it's misused

The website check, daily cap and image check stop casual misuse but not someone determined.
Nothing is ever published automatically, so junk can only reach your private inbox. If you ever
find illegal material, don't download or forward it: delete it in Cloudflare and report it
(in the UK, to the Internet Watch Foundation at report.iwf.org.uk). If junk arrives: in Cloudflare, Security → WAF → Rate limiting rules (one rule is free) and limit
`/upload` to a few requests a minute per visitor. To pause sharing completely, empty
`APP_CONFIG.photoShareUrl` in the app, or delete the Worker's route.

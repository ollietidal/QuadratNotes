# Photo upload service (Cover calibration)

A tiny Cloudflare Worker that receives photos people choose to share from the app
("Share as a reference photo") and keeps them in a private R2 storage bucket. It also
tells the app how many approved photos each habitat has, for the Cover calibration
"Coming soon" screen.

- `POST /upload`: one JPEG plus its details, from the app only. Saved as
  `pending/YYYY-MM-DD/<id>.jpg` and `<id>.json` in the bucket.
- `GET /stats`: number of approved photos per habitat (`seagrass`, `rocky`,
  `saltmarsh`, `other`) and how many are `needed` (50).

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

## Reviewing photos

In R2 → `quadratnotes-photos` → `pending/`, open each `.json` and `.jpg`.

- **Keep** (a real quadrat, no people, nothing that identifies a protected site):
  download both files to your computer, then upload the `.jpg` into
  `approved/<habitat>/` (habitat = `seagrass`, `rocky`, `saltmarsh`, `mudflat` or
  `custom`) so it counts towards Cover calibration. Delete it from `pending/`.
- **Reject:** delete both files.

Score the ones you'll use as "verified" photos with a 100-point grid count on the
straightened photo.

## If it's misused

The website check stops casual misuse from other sites but not someone determined. If junk
arrives: in Cloudflare, Security → WAF → Rate limiting rules (one rule is free) and limit
`/upload` to a few requests a minute per visitor. To pause sharing completely, empty
`APP_CONFIG.photoShareUrl` in the app, or delete the Worker's route.

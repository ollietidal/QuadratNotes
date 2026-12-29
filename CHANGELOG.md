# Changelog

Changes to QuadratNotes, newest first. Anything that changes the **exported data** (columns, files or their
contents) is marked **Export change**, so analysis scripts can be checked. Export columns are described in
[docs/DATA-DICTIONARY.md](docs/DATA-DICTIONARY.md). Released versions are archived on Zenodo:
[10.5281/zenodo.24295028](https://doi.org/10.5281/zenodo.24295028).

## 0.26.0 (29 December 2026)

- **Species icons and groups:** every species button now has a small original line icon for its group, and the
  lists are grouped under them so they're easier to scan. Rocky shore: brown seaweeds; red and green seaweeds;
  lichens; barnacles; mussels and oysters; tube worms, sponges and sea squirts; limpets and chitons; topshells,
  periwinkles and whelks; anemones, crabs, urchins and starfish (each heading says % cover or counts).
  Saltmarsh: glassworts and seablites; grasses; rushes, sedges and arrowgrass; flowering herbs; shrubby plants;
  algae. Seagrass: strap, paddle or thread leaf by genus. On screen only: stored data and exports are unchanged.
- Photo service: private photo inbox page (`/review`, behind a REVIEW_KEY secret) to look through, download,
  move and delete shared photos without the Cloudflare dashboard; the image check now tries each image format
  and records why it failed.

## 0.25.0 (23 December 2026)

Fixes from the first full field test (rocky shore).

- **Maps:** every map now opens on satellite view (Esri World Imagery), which shows the coastline far better,
  with a **Map / Satellite** switch in the corner (remembered) and a **scale bar** that changes as you zoom.
  Quadrat dots and survey outlines are drawn to stand out on the imagery. Esri added to the privacy page.
- **What next?** on the Data tab now opens by itself only the first time you look at a survey, then folds to a
  one-line heading with Show / Hide.
- **One download:** the Export tab now has ticks (quadrats table, species table, photos, GeoJSON, KML,
  OBIS / GBIF archive, backup) and a single **Download** button that puts everything in one .zip; one table or
  map file on its own downloads as it is. Ticks are remembered. Ticking Photos is the bulk photo export.
- **Combine surveys:** "What to export" now has **Choose** as well as This survey / All surveys, so several
  surveys come out together in one set of files (`survey_id` keeps them apart). Surveys stay separate on the phone.
- **Backup reminder:** a download with Backup ticked counts as a backup and clears the reminder. Restore accepts
  either a backup file or a download that includes one.
- **Pools:** "Quadrat is in a rock pool" is replaced by **Pool or standing water: None · Part · Whole quadrat**,
  on seagrass, rocky shore and saltmarsh quadrats. **Export change:** the quadrats table column `rock_pool`
  (yes/no) is replaced by `pool` (`none`, `part`, `whole`); older rocky records convert (in a rock pool → whole).
  Darwin Core gains a "pool or standing water in quadrat" measurement for all three habitats.
- **Photo sharing safety:** only photos taken with the app's camera button, on a saved quadrat with cover or
  species recorded, can be shared (not photos picked from the phone's gallery). The photo service now has a daily
  cap (100 a day by default) and an optional automatic image check (Cloudflare Workers AI) that sends doubtful
  photos to a quarantine folder for a closer look. Nothing is ever published automatically.
- About: the name, logo and habitat artwork are now stated as © Oliver R Thomas, all rights reserved.

## 0.24.0 (17 December 2026)

- **Circular quadrats (hoops):** choose Circle under Quadrat size and enter the inside diameter; the app works out
  the area (56.4 cm ≈ 0.25 m²), used for densities. Circles have no tap-the-squares grid, so cover is entered as
  a %. **Export change:** the quadrats table gains `quadrat_shape` (square or circle) and `quadrat_diameter_cm`
  either side of `quadrat_side_cm`; Darwin Core `samplingProtocol` names a circular quadrat and its diameter.
  "Other" under Quadrat size is now "Other square".
- Appearance buttons renamed: Automatic → **Auto**, Bright sun → **Bright**.
- **Counting part of a quadrat (sub-sampling):** under seagrass shoot counts, rocky shore counts and custom-survey
  counts, a **Counted** box offers Whole quadrat · Half · A quarter · 1 small square (1/25); circles offer half and a
  quarter. The app shows the whole-quadrat estimate and per m², and remembers the choice per species for the survey.
  **Export change:** the species table gains `subsample_fraction` and `shoot_count_per_quadrat`; `subsample_area_m2`,
  `count_per_quadrat` and densities now also cover seagrass, rocky and custom counts (raw count always kept).
  Darwin Core gives the raw count per sub-sample area plus scaled per-quadrat and per m² values.
- Fix: the "Circular quadrat: enter cover below" hint showed on square quadrats too.
- Dwarf eelgrass is now shown as *Zostera noltii* / *Z. noltii* on screen. Stored names and all exports
  (CSV, Darwin Core, GeoJSON, KML) still use *Zostera noltei*, the WoRMS spelling, so data stays matched.
- New browser tests: tests/e2e/circle.e2e.js, tests/e2e/subsample.e2e.js; inat.e2e.js updated for the on-screen name (20 pass).

## 0.23.0 (16 December 2026)

Small tweaks:

- **Repeated quadrat numbers:** saving a quadrat with a number already used in the survey now warns
  ("There's already a quadrat 5 in this survey"). Change the number, or tap Save again to keep both.
- **Surveyor remembered:** a new survey fills in the surveyor from your last survey (kept on this phone).
- **Bright sun** appearance (About → Appearance): black on white with stronger borders, for reading outdoors.
- **Survey area on the Data map** for random-point surveys, as a dashed line behind the dots.
- **Copy summary** under the summary line, for reports and emails.
- **Remove all examples** in one go, from any example's Data tab.
- New browser test: tests/e2e/tweaks.e2e.js (18 pass).

## 0.22.0 (15 December 2026)

Your survey at a glance, on the Data tab:

- **Summary line**, written from the data: e.g. "12 quadrats along 55 m of transect, 14 July 2026. Seagrass in
  11 of 12; densest at Q9 (80%)", or for other habitats the number of species and the most often found.
- **Map of the quadrats**: a dot for each, coloured from pale to dark green by cover (seagrass) or number of
  species (other habitats), with a key. Tap a dot for that quadrat. Quadrats without a position are noted.
  Leaflet is local, so dots show offline; the map background needs signal.
- **One chart**: seagrass cover quadrat by quadrat, or how often each species was found (top 12). Drawn by
  the app, no extra library.
- **What next?**: back it up, get the data out (what each file opens in) and share the records
  (SeagrassSpotter or OBIS/GBIF for seagrass; iNaturalist or OBIS/GBIF otherwise), each with a button to the
  right place on the Export tab. Examples get a short version.
- The saltmarsh example now uses **random points** instead of a transect: 10 points scattered across a
  120 × 80 m marsh, visited by the app's shortest walk, with a saved plan (so Record shows all points done and
  Map shows the area). Its "i" text explains random placement.
- Fixes: the map stays under the top bar and tabs when scrolling (planning maps too); transect example
  quadrats now follow a slightly wavy line down the shore; a duplicate heading id on the Export tab.

## 0.21.0 (13 December 2026)

- **Try an example** (small link at the bottom of the home screen, then pick a habitat): loads a finished survey with made-up data, so people can explore
  the Data and Export tabs before going out. Seagrass (12 quadrats, *Z. noltei* to *Z. marina*), rocky shore
  (10 quadrats, channelled wrack to kelp), saltmarsh (10 quadrats, pioneer to transition) and custom (a sand
  dune template with its own species and quadrat details, 8 quadrats). Tapping again reopens the same one.
  Examples are left out of Darwin Core files and the backup reminder ignores them. Delete them from the Data
  tab like any survey. On each example's Data tab, an "i" by each figure and one for the rows explain what they mean
  (quadrat numbers, transect distances, zones, layers and so on), using that example's own quadrats.
- Custom details in % no longer show a space before the % in the Data list.
- "None" in the Data list is no longer in italics.
- Photo service: `/stats` now reads `counts.json` in the bucket (photos are sorted off Cloudflare);
  README and MAINTAINING updated. The Worker change is pasted into Cloudflare separately.

## 0.20.1 (13 December 2026)

- Fix: sharing a photo failed on iPhone. Safari adds its own camera-data block when the app re-saves
  the photo, and the photo service turned it away. The app now strips every camera-data block before
  sending, so only the picture leaves the phone.
- Clearer messages when sharing fails: "can't reach the service" is now told apart from "the service
  didn't accept this photo".
- Wording: the after-save offer now says "help others judge % cover"; "Photo records" under More formats
  is now "Data sharing options".

## 0.20.0 (12 Dec 2026)
- **Share as a reference photo** (optional), from three places: an offer after saving a quadrat with a photo
  (once per survey, only with signal, with "Don't ask again"); a "Help build Cover calibration" photo list on the
  Export tab; or Share under a photo on a saved quadrat. Shared photos are marked. A screen shows
  exactly what is sent (the photo re-saved without hidden location, time and camera details; habitat; species
  and recorded values; quadrat size; region; location rounded to about 50 km; month; an optional credit name).
  Nothing is sent until the person ticks that they took the photo, it's theirs to give (not taken for an employer
  or client), it shows no people, and they give it to the public domain under CC0, which can't be undone. Site, surveyor and exact location are never sent.
- **Cover calibration (coming soon)** in About: shows how many checked photos each habitat has towards the 50 needed
  to open it.
- The upload service is a Cloudflare Worker with private R2 storage in the EU (`services/photo-upload/`,
  setup in its README). `APP_CONFIG.photoShareUrl` points at it; emptying it hides all of this again.
- Species names in the Data list are now in italics.
- About and README open with what the app is for: helping anyone collect quadrat data that's consistent, reliable and repeatable, to a scientific standard.
- Privacy notice and help guide updated. No change to exports.

## 0.19.7 (6 Dec 2026)
- The screen stays on while GPS is in use (recording, drawing or walking an area, following the arrow to a point,
  marking a fixed point), so the phone doesn't lock mid-walk or during GPS averaging. It switches off when you
  leave those screens. Uses the Screen Wake Lock API (iOS 16.4+, Android Chrome); older phones are unaffected.
  Help guide updated. No change to exports.

## 0.19.6 (5 Dec 2026)
- Bigger touch areas: small buttons (such as Surveys) are now at least 44 px tall, and text buttons such as
  "Choose a different habitat" have an invisible touch area at least 44 px tall. Nothing looks different.
- Issue forms for bug reports and feature requests on GitHub (`.github/ISSUE_TEMPLATE/`), as described in
  CONTRIBUTING.md. No change to exports.

## 0.19.5 (3 Dec 2026)
- Privacy notice: ICO registration number (ZC309534) added and the data controller's full registered name
  given. No change to how data is handled.
- Photo records (Export → More formats): SeagrassSpotter, run by Project Seagrass, is now the suggested
  home for seagrass photos, with a link to its upload page and a note to use it or the Darwin Core file
  for a survey's seagrass, not both (both reach OBIS); iNaturalist stays for other wildlife. Help
  guide, README and data dictionary updated.
- **Export change:** each exported photo's description (EXIF ImageDescription) now also gives the quadrat
  size and habitat (or custom survey name), and seagrass cover for seagrass surveys. Photo file names,
  tables and other files are unchanged.

## 0.19.4 (24 Nov 2026)
- Appearance choice in About: Automatic (follows the phone), Light or Dark, remembered on the phone.
- The survey setup screen shows the habitat's badge beside its heading. Help guide updated. No change to exports.

## 0.19.3 (24 Nov 2026)
- New look for the home-screen badges (seagrass, rocky shore, saltmarsh, custom survey): each layer sits on
  a soft shadow, like cut paper, with deeper shadows in dark mode. Same drawings otherwise; the logo stays flat.
- README banner and link-preview image updated to match. No change to exports.

## 0.19.2 (24 Nov 2026)
- Ko-fi link in one place only: the home-screen footer, plus one line at the end of the help guide and in the
  README. Removed the "Found this useful?" line that appeared after exporting and the support line in About.
- GitHub shows a Sponsor button linking to Ko-fi (`.github/FUNDING.yml`). The tests workflow is back in
  `.github/workflows/` so tests run on every change. No change to exports.

## 0.19.1 (22 Nov 2026)
- Home screen: a "Works best from your home screen" pill under "field testers wanted", shown until the app is
  installed. Its i opens three short steps for your phone (iPhone, Android or computer), with an Install button
  where the browser offers one, and "Hide this tip".
- Feedback form: optional quick picks for which survey, whether it was used on a real survey, and who is sending
  (student, volunteer, researcher or professional, other); a prompt with the questions that help most; the phone
  type (iPhone, Android or other) is sent with each message; and an opt-in usage summary (number of surveys and
  quadrats by habitat, shown before sending). Privacy notice updated.
- Tests are now in the repository (`tests/`) and run automatically on GitHub for every change.
- Contributing guide (`CONTRIBUTING.md`), support note (`SUPPORT.md`) and issue forms for bug reports
  and feature requests. No change to the app or its exports.

## 0.19.0 (21 Nov 2026)
- **Custom survey** for any habitat: make a template with your own species list, one way of scoring them
  (% cover with the grid, count, present/absent, or a Domin or Braun-Blanquet class), an optional "Also count" list
  (e.g. snails in a % cover survey; more can be added in the field) and optional quadrat
  details (number with unit, choice list, yes/no, text). Templates are saved on the phone, can be shared as a
  `.quadratnotes-template.json` file and imported, and each survey keeps its own copy. Transects, random points
  and fixed points work as in the other surveys.
- "Check scientific names" in the template editor looks names up in the GBIF species list (needs signal; only the names
  are sent) and suggests fixes for spelling slips. Adding "snail" in the field when "Snails" is listed uses
  the listed name. Privacy page updated (GBIF, and the OBIS/WoRMS look-ups the Darwin Core download already made).
- Backups include templates; restoring adds any the phone doesn't have.
- Saltmarsh and custom % cover: the grid now shades squares already used by other species in the quadrat
  (they can still be tapped, as plants overlap).
- Fix: the offline cache no longer stores replies from other sites. Before, "Get current conditions" could
  return the weather and tide saved from an earlier look-up near the same spot (with the new time). The cache
  is renewed (`quadratnotes-v9`).
- **Export change:** the data zip includes each custom survey's template as
  `templates/<name>.quadratnotes-template.json`, which can be imported.
- **Export change:** new quadrats column `survey_template` after `habitat` (blank except for custom surveys).
  Custom surveys add `cf_…` columns at the end of the quadrats table, one per quadrat detail.
- **Export change:** new species columns `braun_blanquet` and `presence` after `domin`. `domin` also holds the
  class picked in Domin-scale custom surveys.
- **Export change:** Darwin Core: custom surveys use the template name as `habitat`, describe the template in
  `samplingProtocol`, leave `kingdom` blank and add quadrat details as measurements. Dataset titles for a mix of
  custom and coastal surveys read "Quadrat surveys: …".
- **Export change:** photo descriptions (EXIF) in rocky shore and saltmarsh surveys list only species present,
  not those recorded at 0.

## 0.18.3 (21 Nov 2026)
- Help guide (`help.html`), linked from the home screen footer, About and the README, and available offline.
- "New version ready" banner when an update has downloaded, with Reload and Later. The app also checks for
  updates when it comes back to the screen.
- **Export change:** accented and special letters in site names are now folded to plain letters in survey codes
  and file names instead of becoming dashes (Porth Llŷn → `porth-llyn`, previously `porth-ll-n`). Codes of
  existing surveys are unchanged, but photo and export file names for them follow the new spelling.

## 0.18.2 (20 Nov 2026)
- Privacy page (`privacy.html`), linked from About, the feedback form and the README.
- This changelog, and an updated export guide in `docs/DATA-DICTIONARY.md`.
- Offline cache: only the app's own page is saved as the offline copy (other pages such as the privacy page no
  longer replace it).

## 0.18.1 (20 Nov 2026)
- Feedback form: optional 1–5 rating ("How are you finding QuadratNotes?"). A rating or a message can be sent on its own.

## 0.18.0 (20 Nov 2026)
- Fixed points for plots revisited over time: mark a plot where you stand (GPS averaged over 20 s), tap the map,
  import a CSV/GeoJSON/KML file, or copy points from an earlier survey; then get guided to each one.
- **Export change:** new `*_fixed_points.csv` in the zip (also downloadable from the Fixed points screen and
  re-importable). Map files include fixed points (`feature_type` `fixed_point`; KML folder "Fixed points").
- **Export change:** for quadrats saved at a fixed point, `point_id` is the point's name and `plot_id` is filled
  with it if left blank. In KML quadrat tables the label "Random point" is now "Point".
- Includes 0.17.5–0.17.11, which were not released separately.

## 0.17.11 (20 Nov 2026)
- iNaturalist information moved into More formats ("Photo records").

## 0.17.10 (20 Nov 2026)
- Backup section simplified: explanation behind an "i"; a short Home Screen warning only on iPhone/iPad in Safari.

## 0.17.9 (20 Nov 2026)
- Export tab simplified; table descriptions moved to the README.

## 0.17.8 (20 Nov 2026)
- **Export change:** photos in the zip export now carry their quadrat's GPS position and accuracy, time and species
  list as EXIF, so they can be dragged into the iNaturalist web uploader. File names are unchanged.

## 0.17.6–0.17.7 (20 Nov 2026)
- Feedback form in the field-testers "i" panel (sent through Web3Forms; optional email for replies).

## 0.17.5 (19 Nov 2026)
- Opens from the saved copy after 3 seconds on weak signal instead of waiting for the network.
- Link-preview image and tags; larger tap targets; shorter region names; consistent date display; tab bar aligned
  on wide screens.

## 0.16.0–0.17.4 (Nov 2026)
- Random points: draw or walk the survey area, place random points with an optional minimum spacing, and get
  guided to each one (arrow, compass, skip with reason).
- Backup and restore (merges without overwriting); survey deletion.
- GPS accuracy kept to the centimetre for external GNSS/DGPS/RTK receivers; raw GPS height recorded.
- Per-species seagrass grid; round habitat badges.
- **Export change:** new quadrat columns `survey_area_m2`, `point_id`, `planned_latitude`, `planned_longitude`,
  `distance_from_point_m`, `gps_altitude_m` and `gps_altitude_accuracy_m`; new `*_random_points.csv`; GeoJSON and
  KML map files.

## 0.15.0 (17 Nov 2026)
- First public version: seagrass, rocky shore and saltmarsh surveys; quadrat and species CSV tables; photos in a zip;
  Darwin Core archive for OBIS and GBIF; optional weather and modelled tide from Open-Meteo.

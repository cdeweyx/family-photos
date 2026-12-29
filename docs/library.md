# The library folder

Set `FAMILY_ORIGINALS` to the folder that holds the originals. Otherwise the pipeline and viewer use `originals` in the main checkout’s [settings file](hosting.md#where-to-publish). Without either setting, they look in `~/Pictures/Family Photos/Originals`. They only read from that folder.

The pipeline puts everything it makes in `FAMILY_LIBRARY`, which defaults to `library/` in the main checkout.

`pipeline/fp/paths.py` holds both settings and the id functions. Every script imports it.

## Ids

- Photo: `p` + first 10 hex of sha1(path relative to the originals folder, NFC, forward slashes)
- Video: `v` + the same
- Scene: `<video id>-<start in whole seconds, 5 digits>`, for example `v0123456789-00412`

## Layout

| Path | What | Made by |
|---|---|---|
| `analysis/photos.json` | One row per photo: id, path, w, h (after rotation), orientation, bytes, camera, taken, sharpness | `fp.photos` |
| `analysis/vision/<id>.json` | Apple Vision results for a photo or a poster frame | `fp.vision` |
| `analysis/clip/{ids.json,vectors.npy}` | Image embeddings, float16, unit length | `fp.embed` |
| `analysis/clip/films/<vid>.npz` | The same for films: a frame every four seconds or so, near-repeats dropped, with its scene and second | `fp.video.vectors` |
| `analysis/clip/small/` | The small text model and what it learned from. `fp.small pack` reads it, so keep it | `fp.small` |
| `search/{search.json,words.txt,words.bin,pictures.bin}` | What search loads in the page: every picture and film moment as numbers, and the small text model | `fp.small pack` |
| `analysis/faces/{faces.json,vectors.npy,clusters.json}` | Every face, its embedding, and unnamed groups. A group someone has answered about in `edits.jsonl` or `notes.json` stays exactly as it is when faces are found or sorted again. Some faces in them were added by hand, so don't delete these to start over | `fp.faces` |
| `analysis/faces/notes.json` | Written by whoever looked: plain labels, birthday guesses, groups to join, questions to ask. Points at faces, so it survives regrouping | by hand |
| `analysis/faces/people.json` | The people the app shows, with their faces | `fp.people` |
| `analysis/similar.json` | Near-duplicate and burst groups | `fp.similar` |
| `analysis/captions.jsonl` | One machine-written sentence per item | `fp.captions` |
| `analysis/restore.json` | Per scan: cast, what was changed, before and after numbers | `fp.restore` |
| `analysis/restore_fit.json`, `restore_rolls.json` | Color fit per scan and per roll of film | `fp.restore` |
| `analysis/restore_overrides.json` | Fixes by eye for single scans: dust spots to paint out, things to leave alone | by hand |
| `analysis/dating.json`, `stamps.json`, `match.json` | Dates worked out by eye, date stamps read off tape, spreadsheet notes matched to scenes | by hand, `fp.video.*` |
| `analysis/leads.json` | Pictures chosen by eye: which one leads each year and moment, opens the site, and is in Play (`fp/leads.py` lists the fields) | by hand |
| `analysis/loudness.json`, `levels.json` | How loud each scene is, and the change that evens them out | `fp.loudness` |
| `analysis/video/authored/` | Scene titles, dates, better stills and extra cuts, written by whoever watched | by hand |
| `analysis/video/<vid>/*.json` | probe, frame signatures, blanks, scenes, stamps, transcript | `fp.video.*` |
| `analysis/videos.json` | Rolled up: every video and every scene | `fp.video.rollup` |
| `media/s/<id>.jpg` | 320 px long edge | |
| `media/m/<id>.jpg` | 1280 px long edge | |
| `media/r/{s,m,l}/<id>.jpg` | Restored version of a scan (l is 2880 px) | |
| `media/flip/<scene>.jpg` | 24 frames, 6 across by 4 down, each 192x144, 3 seconds at 8 fps | |
| `media/face/<face id>.jpg` | 160 px face crop | |
| `media/who/<face id>.jpg` | 320 px portrait, from the restored slide when there is one | `fp.people` |
| `media/x/<scene>-<ms>.jpg` | A tape frame shown as a picture of its own | `fp.people` |
| `media/micro-*.jpg`, `micro.json` | Every picture at 64 px, packed together | `fp.catalog` |
| `said/<scene>.json` | What was said, with times, for captions | `fp.catalog` |
| `models/` | Face models, open weights | downloaded once |
| `catalog.json` | What the app loads | `fp.catalog` |
| `settings.json` | The family's name, as `{"name": "…"}`. Later also who a family word means, once the family has said: `"family": {"grandma": ["<person id>"]}` | by hand |
| `name.svg`, `name-phone.svg`, `name-icon.svg` | The family's name as they've had it drawn: for a laptop, a phone and the browser tab. All three or none. The first two have 14 units of clear space around a 208 by 47 (phone: 175 by 40.2) drawing, for its shadow. Without them the name is set in type | by hand |
| `search-test/` | Real searches, what they should find, and the scores. Holds names, so it never goes in git | by hand |
| `edits.jsonl` | Names, dates, stories and everything else the family has told it, append-only | the app's server |
| `stories/<id>.webm` or `.m4a` | Stories told out loud | an earlier version of the app |

**The hand-made ones and the last two can't be made again.** Everything else can be rebuilt from the originals, so back those up.

Every step skips finished work, writes to a temporary name and renames, and can be killed at any point.

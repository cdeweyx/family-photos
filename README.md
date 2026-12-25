# Family Photos

A private way to wander through decades of family photos and home videos. It runs on this Mac, and a copy for the family can go online behind a password.

```sh
./start          # start it and open it: http://127.0.0.1:1969
./start stop     # stop it
./start status   # is it running?
```

It needs Node 24 or newer, pnpm, and a `library/` folder (below). The first start installs packages and builds the page.

The site keeps running after the chat or workspace that started it is gone. macOS still counts it as part of the app it was started from, so quitting that app (Terminal, or whatever ran the command) can stop it. The log in `$TMPDIR/family-photos.log` says when it started and what stopped it.

Only code lives here. The originals stay in their own folder and are never changed. Everything made from them (thumbnails, restored slides, transcripts, the catalog) goes in `library/`, which git ignores. `docs/library.md` says what's in it.

## Finding your way

- **It opens on every album,** with their pictures over them. Click an album to open it, and a picture to see it large.
- **Scroll or drag** to move along. **Pinch, or hold Command and scroll,** to go closer.
- **By year, person, place or occasion** puts the same pictures in different albums.
- **Search** sends every picture up into the air. Type, or choose someone, somewhere or something, and only those come down. On a phone it's the round button at the top right, beside Play.
- **Save photo,** beside an open photo, downloads it on a computer or an Android. On an iPhone or iPad it opens the share sheet, where Save Image puts it in Photos. The file has no place, date or camera in it.
- **Play** opens an album and goes through it by itself, then the next one. The arrows at the sides are one picture back or on. The small albums along the bottom change the year.

| Key | What it does |
|---|---|
| Arrows | Move along, closer and farther. In Play, left and right are one picture, up and down are one album |
| Escape | Back out one step |
| Space | Pause or play |
| `P` | Play |
| `/` | Search |
| `O` (hold) | The original scan of a restored picture. Pressing and holding the picture does the same |
| `M` | Sound |

The site only shows. Names, birthdays, dates and stories are added in chat and saved in `library/edits.jsonl` and `library/stories/`. **Those two can't be made again, so back them up.** Only people with a name there appear as people, and birthdays and ages are never shown.

## Rebuilding the library

The pipeline is Python, in `pipeline/`. It reads the originals from `~/Documents/personal/family-photos` (or `FAMILY_ORIGINALS`) and never writes there. Each step skips what's already done, so any of them can be stopped and run again.

```sh
cd pipeline && uv sync
uv run python -m fp.catalog     # what the app loads: run this after any other step
```

From nothing, run them in this order. It takes many hours, mostly for the films, and needs `ffmpeg`, the Xcode command line tools and a Mac with Apple silicon.

```sh
for step in photos video.all vision embed tags similar restore faces people captions about catalog loudness catalog; do
  uv run python -m fp.$step || break
done
```

A book of a place is made for any place with four pictures or more, up to nine books. To leave one out, list every picture in it under `drops` in `library/analysis/leads.json`, by the place's full name (`{"drops": {"Lakeside Park, Farland": ["p0123…"]}}`), and run `fp.catalog` again. A place with nothing left has no book, and one with a few left still does, so list them all. The pictures stay in their years and in search.

Search needs two more, and again when pictures are added. From nothing it also needs its small text model (`pipeline/SEARCH.md`):

```sh
uv run python -m fp.video.vectors          # what's in the films
uv run python -m fp.small pack             # what the site loads
```

What was chosen or written by hand (names, dates, titles, covers) isn't remade. `docs/library.md` marks which files those are.

## Putting it online

`./publish` makes a copy for the family at photos.conordewey.com, behind one password. It only reads the library. `docs/hosting.md` says what goes up, what stays home and how it's locked.

```sh
./publish --dry-run     # what would go up, and how big. Sends nothing
./publish               # send what changed (the first time: --real)
./publish down          # take it offline in seconds. down --erase also deletes the online copies
./publish up            # put it back
./publish password      # change the password, and sign everyone out
```

To try it on this Mac with a made-up family: `node host/local.ts`, then `node scripts/hosted.mjs http://127.0.0.1:8787 "paper boats"`.

## Working on it

```sh
pnpm install
node server/main.ts             # the server, port 1969
pnpm dev                        # the page with live reload, port 5199
pnpm check                      # types and tests
```

After cloning, run `git config core.hooksPath .githooks` so the media check runs on every commit.

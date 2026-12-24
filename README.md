# Family Photos

A private way to wander through decades of family photos and home videos. It runs only on this Mac.

```sh
./start          # start it and open it: http://127.0.0.1:1969
./start stop     # stop it
./start status   # is it running?
```

It needs Node 24 or newer and pnpm. The first start installs packages and builds the page.

The site keeps running after the chat or workspace that started it is gone. macOS still counts it as part of the app it was started from, so quitting that app (Terminal, or whatever ran the command) can stop it. The log in `$TMPDIR/family-photos.log` says when it started and what stopped it.

Only code lives here. The originals stay in their own folder and are never changed. Everything made from them (thumbnails, restored slides, transcripts, the catalog) goes in `library/`, which git ignores. `docs/library.md` says what's in it.

## Finding your way

- **Scroll or drag** to move through time. **Pinch, or hold Command and scroll,** to go closer. Click anything to open it.
- **Play** runs through the years by itself, starting with the season it is now.
- **People, Places, Traditions, Same age** rearrange the same pictures.
- **Who is this?** puts marks on the faces in an open picture. Click one to name it.
- **Tell the story** records you, or takes it in writing. Play uses your voice.

| Key | What it does |
|---|---|
| Arrows | Move through time, closer and farther |
| Escape | Back out one step |
| Space | Pause or play |
| `P` | Play |
| `/` | Search |
| `I` | Details |
| `O` | The original scan |
| `M` | Sound |

Names, dates, stories and recordings are saved in `library/edits.jsonl` and `library/stories/`. **Those two can't be made again, so back them up.**

The two other timelines that were tried still open at `/flight.html` and `/projector.html`, in the first look. `docs/directions.md` says why the river won.

## Rebuilding the library

The pipeline is Python, in `pipeline/`. Each step skips what's already done.

```sh
cd pipeline && uv sync
uv run python -m fp.catalog     # rebuild what the app loads, after any other step
```

## Working on it

```sh
pnpm install
node server/main.ts             # the server, port 1969
pnpm dev                        # the page with live reload, port 5199
pnpm check                      # types and tests
```

After cloning, run `git config core.hooksPath .githooks` so the media check runs on every commit.

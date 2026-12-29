# Maintaining Family Photos

Run commands from the repository root unless a step says otherwise. For a demo with made-up pictures, follow [Try the demo](../README.md#try-the-demo).

## Back up the library

Keep the originals and the library in separate folders. Set `FAMILY_ORIGINALS` to the folder of source files and `FAMILY_LIBRARY` to the folder for everything the pipeline makes. Use the same settings for the pipeline and server. By default, worktrees share the main checkout’s ignored `library/` folder.

Back up the originals and the library before rebuilding. The pipeline can’t recreate `edits.jsonl`, the recordings in `stories/` or choices someone made by hand. The [file list](library.md#layout) identifies those files, including face groups and cover choices. The viewer has no editing controls. Keep corrections in the append-only edits file.

## Build the library

The pipeline runs on a Mac with Apple silicon. Install uv, Python 3.12, FFmpeg and the Xcode command line tools. A first run can take hours, especially for video.

```sh
cd pipeline
uv sync
for step in photos video.all vision embed tags similar restore faces people captions about catalog loudness catalog; do
  uv run python -m "fp.$step" || break
done
```

If a step fails, fix it before continuing. You can rerun the loop. The video steps skip finished work. The first catalog gives the loudness step its scenes. The second picks up the sound levels.

Stay in `pipeline/` for the rest of this section. After changing the analysis or choosing covers, rebuild the catalog the app reads.

```sh
uv run python -m fp.catalog
```

For a new library, follow the [search instructions](../pipeline/SEARCH.md#making-them) to make the small text model before packing the files. After adding pictures or films, rerun the pipeline above. Update search with these commands once the model is ready.

```sh
uv run python -m fp.video.vectors
uv run python -m fp.small pack
```

### Leave out a place

The pipeline selects up to nine places with at least four pictures each. To remove a place album, use its full label as a key under `drops` in the library’s `analysis/leads.json`. Set the value to a list of every item ID in that album. Run `uv run python -m fp.catalog` again from `pipeline/`.

The album stays as long as it has one picture left. Removing it leaves the pictures in their years and in search.

## Run the local viewer

With the library ready, use Node.js 24 or newer and pnpm. The first start installs dependencies and builds the page. Run these commands separately to open the viewer, check its status or stop it.

```sh
./start
./start status
./start stop
```

`./start` opens the viewer on this Mac only. It defaults to port 1969. Set `FAMILY_PORT` to use a different port. The server runs in the background, but quitting the app that started it can stop it. Check `family-photos.log` in the system temporary directory for startup and shutdown details.

For live reload, run `node server/main.ts` in one terminal and `pnpm dev` in another after `pnpm install`. Stop the background viewer first if it’s using the same port. The development server defaults to port 5199.

## Check the hosted viewer locally

Run `node host/local.ts` to start the password-protected test site. This check needs FFmpeg and `ffprobe`. In another terminal, set `DEMO_URL` and `DEMO_PASSWORD` to the values the first terminal printed. With Playwright’s Chromium installed, run the browser check.

```sh
node scripts/hosted.mjs "$DEMO_URL" "$DEMO_PASSWORD"
```

## Publish changes

Use the [hosting guide](hosting.md#the-first-time) for initial setup. For an existing hosted copy, `./publish --dry-run` lists what would go up and estimates its size. It sends nothing. Run `./publish` to send changes and keep existing sessions signed in.

- **Password.** Update the password file as described under [Keys](hosting.md#keys). Run `./publish password` to sign everyone out.
- **Take offline.** Run `./publish down` to block access. Adding `--erase` also deletes the online copies.
- **Restore access.** Run `./publish up` to bring the hosted copy back. See [Taking it down](hosting.md#taking-it-down) for recovery details.

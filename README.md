<p align="center">
  <img src="https://github.com/cdeweyx/family-photos/raw/main/docs/readme/spine.svg#gh-light-mode-only" width="320" alt="Family Photos">
  <img src="https://github.com/cdeweyx/family-photos/raw/main/docs/readme/spine.svg#gh-dark-mode-only" width="320" alt="Family Photos">
</p>

<p align="center">Private albums for photos and home movies.</p>

<p align="center">
  <a href="#albums">Albums</a> ·
  <a href="#try-it">Try it</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <img src="https://github.com/cdeweyx/family-photos/raw/main/docs/readme/cover.svg#gh-light-mode-only" width="100%" alt="An illustrated 1992 album with a sailboat on the cover, surrounded by six loose prints.">
  <img src="https://github.com/cdeweyx/family-photos/raw/main/docs/readme/cover.svg#gh-dark-mode-only" width="100%" alt="An illustrated 1992 album with a sailboat on the cover, surrounded by six loose prints.">
</p>

Say your family spent every summer at the same lake. Open 1992 for one summer’s photos. Go back to All Years (All on small screens), choose Place, then open the lake’s album to see trips across the years.

## Albums

Family Photos opens on a shelf of albums, one for each year. Choose Year, Person, Place or Occasion to see the same prints settle into different albums.

- **Browse.** Drag or scroll along the shelf. Open an album, then a photo or a scene from a home movie. Pinch to zoom, or hold Command and scroll.
- **Search.** Type a year, a place or something you remember seeing. Search also looks for words people said in home movies.
- **Play.** Photos and movie clips fill the screen. The next album opens automatically when the current one ends. Move the pointer or tap the screen to show the controls. The side arrows step through pictures. Choose a cover along the bottom to jump to another album.
- **Compare.** Press and hold a restored photo to see the original scan.
- **Save.** Choose Save photo to download a copy. On an iPhone or iPad, choose Save Image if the share sheet opens.

<details>
<summary>Keyboard shortcuts</summary>

| Key | Action |
| --- | --- |
| Left / Right | Move back or forward |
| Up / Down | Zoom in or out. During Play, Up goes to the previous album and Down to the next |
| Escape | Go back one step or leave Play |
| / | Open Search |
| P | Start or leave Play |
| Space | Pause or resume a movie or slideshow |
| M | Mute or unmute |
| Hold O | Show the original scan of a restored photo |

</details>

## Try it

The local demo builds albums for a fictional family. You’ll need Node.js 24 or newer, pnpm and FFmpeg with `ffprobe`.

```sh
pnpm install
node host/local.ts
```

Open the address the terminal prints and enter the demo password it shows.

Choose Search, type `balloon` and press Enter. Open the matching clip. It starts partway through, where the demo marks a match. You’ll see a video test pattern.

Press Control-C in the terminal to stop the demo.

## Privacy

The originals stay on the Mac. The pipeline reads them and saves thumbnails, restored scans and search files in a separate library. Git ignores the default library folder.

The browser runs [search](pipeline/SEARCH.md) locally, so your search terms stay on your device. Save photo strips camera, date and location metadata from the JPEG. The filename can still include the year and title.

Families can also share a read-only copy behind a password. The [hosting guide](docs/hosting.md) explains what goes online and what stays on the Mac.

## Development

The interface uses Preact and WebGL. The local server runs on Node.js. The Python [pipeline](pipeline/fp) groups photos and movie scenes into albums.

After `pnpm install`, enable the commit hook and run the checks.

```sh
git config core.hooksPath .githooks
pnpm check
```

The commit hook blocks common media and data files. Review the diff for private details in text, too. `pnpm check` runs type checks and tests.

To add photos, [build the library](docs/maintenance.md#build-the-library). The [maintenance guide](docs/maintenance.md) covers backups, local development and publishing.

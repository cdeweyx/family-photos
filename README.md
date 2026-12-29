<p align="center">
  <img src="docs/readme/spine.svg" width="320" alt="Family Photos">
</p>

<p align="center">Turn a folder of photos into yearly albums.</p>

<p align="center">
  <strong><a href="#try-the-demo">Try demo</a></strong> ·
  <a href="#use-your-own-photos">Your photos</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="docs/readme/cover.webp" width="100%" alt="A capybara family on a navy 1996 album, surrounded by prints of a sled ride, a birthday, a road trip and a dive.">
</p>

## Try the demo

With Node.js 24 and pnpm installed, run these commands from the repository root.

```sh
pnpm install
pnpm demo
```

Open the address in your terminal. Choose the birthday cake above 1996 to play a home movie. Switch from Year to Place to see every trip to Lily Pond.

![The demo shows six albums on a shelf. Photos and movies sit above each year.](docs/readme/viewer.webp)

Press Ctrl+C to stop the demo. You can then delete the generated files in `demo/dist`.

## Use your own photos

Choose a folder with up to 1,024 JPG or JPEG photos. Family Photos includes subfolders and skips movies. Your originals stay untouched. Nothing gets uploaded.

From the repository root, run these commands with Node.js 24 and pnpm. Replace the path with your folder.

```sh
pnpm install
pnpm photos "/path/to/photos"
```

Your browser opens a shelf of albums by year. Photos with no camera date go in Unknown date.

Press Ctrl+C to stop the viewer and clear its previews. If cleanup fails, delete the folder named in the warning. After a crash, delete only that session’s folder under `.context/tmp/`. Its name starts with `photos-`.

<details>
<summary>Preview limits</summary>

Each session shows up to 1,024 photos or 256 MiB of previews, whichever comes first. The viewer skips files over 64 MiB, 52 megapixels or 16,384 pixels on either side. It stops after 4,096 skipped files.

</details>

## Development

Before committing, run `git config core.hooksPath .githooks` to block private media and catalog files. Check the diff for private details in text, too.

Run `pnpm check` for type checks and tests. See the [maintenance guide](docs/maintenance.md) for the full workflow.

`pnpm demo:build` writes the static demo to `demo/dist`.

## License

The [MIT license](LICENSE) covers the original code and the Family Photos wordmark. You can share the illustrations and films as part of the demo, its forks and their documentation. The [artwork terms](demo/ARTWORK.md) also apply to the README cover and screenshot.

Third-party materials keep their own licenses. The demo build includes `NOTICE.txt`. See also the [pipeline notices](pipeline/licenses/NOTICE.md).

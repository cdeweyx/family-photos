<p align="center">
  <img src="docs/readme/spine.svg" width="320" alt="Family Photos">
</p>

<p align="center">Turn a folder of photos into yearly albums.</p>

<p align="center">
  <strong><a href="https://photos-demo.conordewey.com/">Try demo</a></strong> ·
  <a href="#use-your-own-photos">Your photos</a>
</p>

<p align="center">
  <img src="docs/readme/cover.webp" width="100%" alt="A capybara family on a navy 1996 album, surrounded by prints of a sled ride, a birthday, a road trip and a dive.">
</p>

## Try the demo

Watch a bird steal a strawberry from the [birthday cake](https://photos-demo.conordewey.com/#birthday) in a 1996 home movie. There's nothing to install.

![The demo shows six albums on a shelf. Photos and movies sit above each year.](docs/readme/viewer.webp)

The [MIT license](LICENSE) covers the original code and the Family Photos wordmark. The [capybara artwork](demo/ARTWORK.md) is for the demo, its forks and their documentation only. Third-party materials keep their own licenses.

## Use your own photos

Choose a folder with up to 1,024 JPEGs on your computer. Family Photos includes subfolders and skips movies. It never uploads or changes your originals.

With Node.js 24 and pnpm installed, run these commands from the repository root. Replace the path with your folder.

```sh
pnpm install
pnpm photos "/path/to/photos"
```

Your browser opens a shelf of albums by year. Photos with no camera date go in Unknown date.

Press Ctrl+C to stop the viewer and clear its previews.

<details>
<summary>Preview limits and cleanup</summary>

Each session shows up to 1,024 photos or 256 MiB of previews, whichever comes first. The viewer skips files over 64 MiB, 52 megapixels or 16,384 pixels on either side. It stops after 4,096 skipped files.

If cleanup fails, delete the folder named in the warning. After a crash, delete only that session’s folder under `.context/tmp/`. Its name starts with `photos-`.

</details>

## Development

After `pnpm install`, run `pnpm demo` to preview the demo locally. Open the address in your terminal. Press Ctrl+C to stop it.

`pnpm demo:build` writes the static site to `demo/dist`, including third-party notices in `NOTICE.txt`.

Before committing, run `git config core.hooksPath .githooks` to block private media and catalog files. Check the diff for private details in text, too.

Run `pnpm check` for type checks and tests. See the [maintenance guide](docs/maintenance.md) for the full workflow.

See the [pipeline notices](pipeline/licenses/NOTICE.md) for third-party licenses.

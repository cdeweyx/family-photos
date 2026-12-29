<p align="center">
  <img src="docs/readme/spine.svg" width="260" height="59" alt="Family Photos">
</p>

<p align="center">
  Turn photos into yearly albums.<br>
  <strong><a href="https://photos-demo.conordewey.com/">Try demo</a></strong> ·
  <a href="#use-your-own-photos">Use your own photos</a>
</p>

<p align="center">
  <a href="https://photos-demo.conordewey.com/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/cover-dark.webp">
      <img src="docs/readme/cover.webp" width="2880" height="1440" alt="Open the demo with the capybara family’s 1996 photo album.">
    </picture>
  </a>
</p>

<p align="center">
  Watch a bird steal a strawberry in the <a href="https://photos-demo.conordewey.com/#birthday">birthday movie</a>.
</p>

## Use your own photos

Choose a folder with up to 1,024 JPEGs on your computer. The local viewer includes subfolders and skips movies. It never uploads or changes your originals.

Install Node.js 24 and pnpm. From the repository root, run these commands with your folder’s path.

```sh
pnpm install
pnpm photos ../photos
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

## License

The [MIT license](LICENSE) covers the original code and the Family Photos wordmark. The [capybara artwork](demo/ARTWORK.md) is for the demo, its forks and their documentation only. Third-party materials keep their own licenses.

See the [pipeline notices](pipeline/licenses/NOTICE.md) for third-party licenses.

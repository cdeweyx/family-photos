# Family Photos

- **Originals are read-only.** Set `FAMILY_ORIGINALS` to the source folder. Never write, rename, move or delete anything there.
- **Keep everything you make from the originals in the library.** `FAMILY_LIBRARY` sets its location. By default, workspaces share the main checkout’s gitignored `library/` folder.
- **Private.** No media, names, transcripts, captions or catalog data in git, in tests, in PR text or in issue trackers. `.githooks/pre-commit` refuses the file types; the rest is on you. Tests use made-up data.
- **No page makes an outside request** (fonts included). The local server (`./start`) listens on 127.0.0.1 only.
- **The hosted copy** (`host/`, [hosting guide](docs/hosting.md)) requires a password. Only `./publish` can upload changes. Get the owner's approval before the first upload of real photos. Publishing leaves the library unchanged. A plain `./publish` keeps everyone signed in. Test locally with the made-up family (`node host/local.ts`). Never test on the live site.
- **Bulk face, speech and image analysis runs on this Mac.** Claude may view selected photos, frames and screenshots while designing.
- **Guesses look like guesses.** Every date carries a confidence and its evidence. Only use names the family has confirmed.

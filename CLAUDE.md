# Family Photos

- **Originals are read-only:** `~/Documents/personal/family-photos`. Never write, rename, move or delete there.
- **Everything made from them** goes in the library folder, `~/Documents/development/projects.nosync/family-photos/library` (main checkout, gitignored), so it outlives any one workspace. One setting, `FAMILY_LIBRARY`, holds that path.
- **Private.** No media, names, transcripts, captions or catalog data in git, in tests, in PR text or in issue trackers. `.githooks/pre-commit` refuses the file types; the rest is on you. Tests use made-up data.
- **No page makes an outside request** (fonts included). The local server (`./start`) listens on 127.0.0.1 only.
- **The hosted copy** (`host/`, docs/hosting.md) goes to photos.conordewey.com behind a password. `./publish` is the only way anything goes up. The real pictures went up on December 25, 2026, after Conor's yes. A plain `./publish` sends changes and signs nobody out. Try things with the made-up family on this Mac (`node host/local.ts`), never at the real address. It only reads the library.
- **Bulk face, speech and image analysis runs on this Mac.** Claude may view selected photos, frames and screenshots while designing.
- **Guesses look like guesses.** Every date carries a confidence and its evidence. Never name a person Conor hasn't confirmed.

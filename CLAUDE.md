# Family Photos

- **Originals are read-only:** `~/Documents/personal/family-photos`. Never write, rename, move or delete there.
- **Everything made from them** goes in the library folder, `~/Documents/development/projects.nosync/family-photos/library` (main checkout, gitignored), so it outlives any one workspace. One setting, `FAMILY_LIBRARY`, holds that path.
- **Private.** No media, names, transcripts, captions or catalog data in git, in tests, in PR text or in issue trackers. `.githooks/pre-commit` refuses the file types; the rest is on you. Tests use made-up data.
- **Local only.** The server listens on 127.0.0.1, and no page makes an outside request (fonts included). Nothing is deployed or uploaded.
- **Bulk face, speech and image analysis runs on this Mac.** Claude may view selected photos, frames and screenshots while designing.
- **Guesses look like guesses.** Every date carries a confidence and its evidence. Never name a person Conor hasn't confirmed.

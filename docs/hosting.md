# The hosted copy

The hosted copy lets the family browse behind one password. The Mac keeps the originals, the library and the edits.

## How it's put together

| Folder | What's in it |
|---|---|
| `host/shared/` | The front door: the password, sign-ins, the guess counter, sending files, the password page's logic. It knows nothing about Family Photos |
| `host/photos/` | What's this site's own: its addresses (`files.ts`), and how the password page looks (`door/`) |
| `host/publish/` | `./publish`. `store.ts`, `jpeg.ts`, `film.ts` and `check.ts` would work for any site. `trim.ts` and `make.ts` know this catalog |
| `host/wrangler.jsonc` | Build settings, bindings and local demo values |

## Where to publish

Keep `.env.owner.json` in the main checkout. All worktrees share this file. Git ignores it. Make it readable and writable only by you (`chmod 600 .env.owner.json`). The local demo doesn't need it.

If you're upgrading, copy the existing values into a JSON object. Keep the same destination so your next publish updates the existing site. For a new site, use your own values.

| Key | Value |
|---|---|
| `originals` | Optional path to the read-only source folder. `FAMILY_ORIGINALS` takes precedence. |
| `address` | The former `vars.ADDRESS`, an HTTPS origin with no path or trailing slash |
| `account` | The former `account_id` |
| `bucket` | The former `r2_buckets[0].bucket_name` |
| `program` | The former Worker `name` |

Use strings for all five values. Keep passwords and keys in the [key files](#keys). Before a remote command, `./publish` checks all four destination fields. It derives the custom domain from `address` and removes the temporary config when the command returns.

A Cloudflare Worker answers every request. It checks the sign-in first, and only then reads one file from a private bucket.

## The locks

- **Every request is checked,** whatever it asks for and wherever it comes from. Signed out, every address gives the password page or the same refusal, whether or not a file is there. If anything is missing or breaks, it stays shut.
- **A sign-in is a signed cookie.** Only this exact address can set it or be sent it (`__Host-`). It lasts 180 days, and visiting starts that again. The password is part of what signs it, so changing the password signs everyone out.
- **Wrong guesses wait longer each time,** per internet address: five free, then 30 seconds, 1 minute, 5 minutes, 15 minutes. The whole site never locks, since a stranger could set that off.
- **Stored files are locked with a key only the Worker and this Mac have** (customer-provided encryption), under scrambled names. Someone who can list or copy the storage gets neither the pictures nor a clue about them.
- **Nothing is kept on the way.** Only the viewer's own browser may keep a file, and signing out clears it.
- **Other sites can't use a sign-in,** the main website included: they can link here, but can't load, read or frame anything.

## What goes up

`trim.ts` starts from nothing and copies in only listed fields, for only what the page shows. Hidden pictures, copies and damaged ones never go up, and the sheets of tiny pictures are drawn again without them.

- **Stays home:** folder and file names, reasons for dates, birth dates, guesses about people, anyone without a name, the names of people outside the family in titles and captions (listed in `names-left-out.json`, beside the file key: `titles` go from titles and captions, `everywhere` from the spoken words too, `swaps` says a thing another way, like "school" for a school's name, and publishing stops if anything in `never` is left), what's written or said about someone's health, the place written on a moment (only the names of the Places books go), the edits, whole tapes, and anything a camera wrote into a picture.
- **Birthdays keep only their year.** Titles lose the number, and sentences or spoken lines that tell an age are left out. A picture or film whose words told an age keeps only its year too.
- **Addresses and numbers stay home.** A title, sentence or spoken line with a street address, phone number, email address, or anything like a card, account or social security number is left out.
- **Sizes are the ones online.** The list says how big the file here is, not the original, so zooming stops where the picture runs out.
- **Save photo** hands over the largest picture that's already up, which the page can load anyway. It has no address of its own, and it asks whether the sign-in still counts before every save.
- **Films** are cut to one file a scene, so the parts of a tape that aren't shown aren't there to find.
- **Search** goes up when `library/search/` has its four files, and the page goes by words when it doesn't. Anything not shown is dropped from them here, and a film's seconds have to fall inside its own scene. It stops if they're older than the library: a shown picture they don't have, or one the library no longer has.
- **It stops** if an edit can't be read, a shown film runs into a hidden one, or a last look (`audit`) finds something that shouldn't be there.

`./publish page` sends a new page around the list that's already up, and never reads the library, so it can go up while that's being worked on. It signs in, copies the list, search and the tiny-picture sheets from the site, and puts the new page with them. If the new page wants its sheets another size, it lays the same tiny pictures out again. Pictures, films and words stay where they are. The page before stays in storage, out of reach, until the next `./publish`. Code that needs something new in the list, the search files or the pictures still needs a whole `./publish`.

What it makes goes in `site/` beside the library (or `FAMILY_SITE`), so nothing is made twice. `./publish convert` makes the films ahead of time, one at a time. It takes turns with every other heavy job on this Mac (`turns.ts`): a file called `pause` in that folder is the turn. Make it so that it fails if it's there already, put your name inside, wait for `resting`, and delete it when done. The conversion takes 20 minutes at a time, leaves the next turn to whoever is waiting, and stops while the Mac is busy or short on memory. `./publish clear` makes room on this Mac: it deletes films it made that are safely in storage, and the next publish still counts them. `./publish convert --again` makes them again.

## Keys

All in `~/.config/family-photos/`, readable only by this user, never in git and never printed.

| File | What it is | If it's lost |
|---|---|---|
| `site-password` | The family's password | Write a new one, then `./publish password` |
| `file-key` | Locks the stored files | `./publish setup`, then `./publish` sends everything again |
| `storage-key.json` | Lets this Mac write to the one bucket | Make another in Cloudflare, then `./publish key` |

Files that start with `made-up-` are for the made-up family.

## The first time

1. `./publish setup` makes the bucket and the program and gives the program its secrets.
2. Make a storage key in Cloudflare (R2, then Manage API Tokens) with Object Read & Write on the bucket you named in `.env.owner.json` only, then `./publish key`.
3. `./publish --made-up`, and look around. `./publish --dry-run` says what the real one would send.
4. `./publish setup`, then `./publish --real`. From then on it's a plain `./publish`, which signs nobody out, and `--made-up` is refused at the real address.

`./publish check` runs after every publish: it tries one of every kind of file from outside, signed out, with a made-up sign-in, and right after a signed-in visit, and tries to open a stored file without its key.

## Taking it down

`./publish down` takes the password away from the Worker, which then answers nobody, and then the pointer to the pictures. Without this Mac: in the Cloudflare dashboard, open Workers and select your program. Open Settings, then Domains & Routes, and remove the domain.

`./publish up` puts it back with one command: the password from its file, then whatever isn't in storage yet, then the pointer. Everyone who was signed in still is, unless the password in the file is a new one. `down` waits until the site itself answers nobody before it says so.

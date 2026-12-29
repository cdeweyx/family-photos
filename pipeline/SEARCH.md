# Search

Someone types "kids flying kites" and gets the pictures that show it, films included. It all happens in the page: no server work, no packages, and what's typed never leaves the browser.

## How a search is answered

1. **What's exact is looked up** (`shared/ask.ts`): people the family has named, places, years, decades, months, seasons, "home movies", and "when [name] was little". A holiday is the same one however it's written ("July 4", "Fourth of July", "Xmas", "Bday": `same` in `web/src/river/find.ts`), and one with a date of its own also finds what was taken that day, when the date is sure. A misspelling is put right only when it isn't a word of its own. A picture has to match all of these.
2. **What's left is looked for in the pictures** (`shared/pictures.ts`). A small text model turns the words into a place among the pictures, and the likeness to each one is a multiplication. A film is as like as its best moment, and opens there.
3. **What people wrote or said beats a guess.** A title, a note or a story counts by itself. A moment's title finds every picture in it, the one it was named for first. A few words someone says together in a film rank above the best guess. Once pictures with the words on them plainly show it, though, a film that only says them in passing is left out. A computer's caption only lets a weaker likeness through. Being in the occasion always counts.
4. **A name isn't something to see.** Pictures can't show what a dog is called, and asking them brings back hundreds. The archive's own capitals say which words could be names. If the likeness to one is flat, or doesn't agree with where the word is written (`stands` and `agree` in `TUNED`), only written and spoken words count. In the same way, "field trip" isn't a picture of a field: when a moment's title has all the words and its pictures don't look like them, nothing else is guessed at.
5. **Nothing beats junk.** Everything looks a little like anything, so unless one picture is a clear match (`there`), or its words agree, nothing shows. Then films where someone says it. For one thing by name, if even the best match is a weak one (`weak`), only pictures with the word on them show: a rowboat is near a kayak and isn't one.
   A word for someone's own relative ("grandma", "my brother") never goes by looks, since that would be guessing who it is. Until the family has said, only words count, and "Grandma" with a surname isn't everyone called that. "A mother and her baby" could be anyone, so that does.

**The copy online** keeps birthdays out of what can be looked at, so a birthday picture there is found by its words and its occasion: "birthday cake" gives the birthdays, and "cake" alone gives them after everything that says or shows cake.

`shared/finder.ts` puts these together. The first time someone opens the search field, the page reads the files into a worker (`web/src/river/find.worker.ts`), once, and keeps only the packed numbers. Until they're here, words answer at once, and what the pictures show joins behind them, so nothing moves from under a finger. If the files are missing, it's words from then on.

## The files

`library/search/`, made by `fp.small pack`. The page reads all four, and nothing hidden is in them.

| File | What |
|---|---|
| `search.json` | Which picture each row is, for a film how many seconds into its scene, and the shape of the model |
| `words.txt`, `words.bin` | The small text model: common English words and pieces of words, none from the archive. A piece that carries on a word has a 0 in front |
| `pictures.bin` | Every picture and film moment, 256 small numbers each |

## Making them

```sh
uv run python -m fp.embed            # photos, as numbers (SigLIP2 so400m)
uv run python -m fp.video.vectors    # films: a frame every four seconds or so, near-repeats dropped
uv run python -m fp.small pack       # after new pictures, or after hiding one
```

All of it can be stopped and run again. When something's hidden it's gone from search at once, since the page leaves out anything hidden. Packing again also takes its numbers out of the files.

**The small text model** only has to be made again when starting over:

```sh
uv run --with onnx python -m fp.textmodel          # the full text model in 8 bits, about 450 MB
uv run python -m fp.small teach phrases.json       # its answer for each phrase: any list of everyday picture captions
uv run python -m fp.small train
```

The full model's answers are the lesson, so nobody has to label anything. It starts from a tiny open model that already knows English, downloaded once ([where it's from](licenses/NOTICE.md)), and learns to land a phrase in the same place among these pictures. A word it doesn't know is read in the pieces it does. `split` and `pieces` have to match in `small.py` and `shared/small.ts`.

## Changing it

The settings are in `TUNED` in `shared/ask.ts`. They were picked on half of a set of real searches, and checked once on the other half. That set holds names, so it lives in `library/search-test/`, never in git. Don't change a setting by trying a few searches by hand: score it there.

Some pictures look a little like everything. Each one's usual likeness is taken off first (`usual`), or the same few win every search.

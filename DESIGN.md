# Design

## Brand

**Precedence.** What the person asked for, then a reference they gave, then this section, then anyone's defaults.

**Idea.** Every picture is one loose print, and every print has an album it goes home to.
**The one rule.** A print never appears and never goes away. It only moves: out of a book, into the air, into another book, up to your face. If a move can't be shown as prints going somewhere, it's the wrong move.
**The other rule.** The pictures do the talking. No titles, dates, counts or descriptions over them, and no button that isn't a way through them. The one exception is Save photo, which is off the picture.
**One room.** The wall is the same pale blue on the ledge, in the air and around an open picture. It never flips.
**Attributes.** Quiet (never loud or childish). Well made (never glossy or fake-worn). Light on its feet (the fun is in how things move, not in how they're decorated).
**Name.** The family's own, from `library/settings.json`. Without one it says "Family Photos". The browser's title is that name and "Photo Album" (`web/src/core/title.ts`), the same in every view. A phone's Home Screen gets the name alone.
**Borrowed from.** Cloth-bound albums: dyed book cloth, gilt page edges, a window in the cover, a stamped title, a silk ribbon.
**The loud thing.** The pictures. Nothing the interface draws competes with them.

**Mark.** The spine of an album: navy cloth, two gilt bands, the family's name stamped in gold. The family's own drawing lives in the library (`docs/library.md`), never in the repo. Without one, the family site sets the name in Goudy. The demo and local folder viewer use the hand-lettered “Family Photos” spine (`docs/readme/spine.svg`).
**Voice.** Warm, short, and rare. Title Case for anything you press or choose ("Year", "All Years", "Search") and for the names of albums ("On Stage"). Sentence case for anything it tells you, and for what Save photo says, since its words turn into the answer. Never "assets", "media", "content", "library" or "archive" on a button.

**Motion principles.** The hand leads (a move starts within two frames and can be caught at any point). Things keep their identity (the one rule). The room stays put: pictures move, and the wall behind them doesn't change.

**Anti-references.** The dark photo viewer (near-black, system font, pills, equal squares) and the bright toy box (primary colors, fat numbers). Both were earlier versions, and both were wrong.
**Never.** Cream paper, sepia, fake scuffs, tape reels, loupes, hairlines everywhere, tracked capitals, a bar of links across the top, a background that changes color from one view to the next, an opening sequence, a caption on an open picture.

## Color

| Token | Value | Where |
|---|---|---|
| Wall | `#e9eef2` | Behind everything, a little lighter in the middle |
| Deep | `#dde5eb` | The same wall, a shade deeper, eased in as one picture opens |
| Dark | `#07090d` | Play only. It fades there and back |
| `--navy` | `#152238` | Words and the main button |

A picture stands out from a pale wall by its size, a thin white border, and a wide soft shadow with some navy in it. Never by darkening the room.

Ten cloths, in `web/src/core/look.ts`: claret, straw, navy, chalk, bottle green, sage, Nile blue, shell, slate blue and lawn, each with its own foil and ribbon. A year takes its cloth from its last digit, so it never changes. Books for people, places and occasions are dyed in the order they stand. A pale cloth takes a dark stamp, a dark cloth a pale one.

## Type

- **Goudy** (Sorts Mill Goudy) for the name, titles, covers and every choice made in words, and for all the words in the bar on the ledge, the search box and what's typed in it included.
- **Hanken Grotesk** for what you read or press, 15px and up.
- **Five sizes, `--f1` to `--f5`, set once in `web/src/river/style.css`.** Nothing sets a size of its own. All five step down together on a phone and up on a very wide screen.

| Token | Where | On a laptop |
|---|---|---|
| `--f1` | The family's name | 40 to 84px |
| `--f2` | What's said in a film, years with nothing in them | 28px |
| `--f3` | Choices and titles, in Goudy | 21px |
| `--f4` | Reading | 17px |
| `--f5` | Small print | 15px |

- **Three weights.** Goudy 400, Hanken 450 to read and 550 to press. Never a slanted Goudy: there's no real italic, so the browser fakes one.
- Both are open fonts served from here, with their licenses beside them in `web/src/fonts/`.

## Light

One light for everything: high on the left. `sun` in `web/src/river/glass.ts` is `(-0.39, -0.92)`, and every shadow falls down and a little right.

- **A print lying down** has a thin line of shadow where it touches. One that's lifted has a soft one that moves away from it.
- **An open picture's shadow** grows with the picture, falls far, and stays light. A dark or gray one makes the wall look dirty.
- **Glass on a pale ground** is drawn by one dark edge, lit only where the light meets it. A second line inside the edge makes it look like molded plastic. On a dark ground it's drawn by its bright edge.
- **The ledge** is one polished surface with no line across it. What stands on it shows in it, fainter where there are words.
- **A picture is cut square.**

## Lining up

- The spine is the same thing in the same place at every depth, 47px tall on a laptop and 40 on a phone, level with the way back. It leaves with the other controls when a picture fills the screen, and in Play. On a phone it also steps aside while everything's in the air, and on one held upright for as long as a search is on.
- **The spine is a small album lying on its side,** and acts like one (`web/src/river/album.ts`). Put the pointer on it, or reach it with Tab, and it tips toward you as if a finger had hooked it, so its cover shows, and a light follows your hand across the gold. Press it and the cover lifts, seven real prints slide out into a fan like a hand of cards, hang there long enough to be seen, and each drifts back to its own book. Going home starts at once and never waits for it. It does this on the ledge too, so it's never a dead press. The prints it deals are bright ones that were out of sight, off the side of the page or right behind a larger one, so none is ever seen to go. The words on it stay readable, and nothing around it moves. With reduced motion, only the light changes.
- The spine and the first book share a left edge. The bar is centered on the page.
- The arrows sit just over the two ends of the tabs, never on a picture or the book. Around an open picture they sit in the space beside it, or under it on a phone.
- On a phone the second picture hangs right under the first. Columns that come out nearly the same height line up.
- Marbles in a row rise and fall together, so a row is always level. People's names always take two lines, first over last.
- On a short phone the first row still clears the search field, and the last row of names clears Sign Out. The marbles get smaller, never under 44px, and the shortest phones leave out the places.
- A column's large prints stay over their own book, worked out from where you see them and not from where they are.
- Large prints never cover each other. From the book up, each one clears the last, so nobody loses a face. One with no room goes back in with the small ones. They're the ones that show what the book is about, never two from the same minute or of the same thing, never the cover over again, and none is cut off by the side of the page.
- An open cover leaves most of the width to pictures, and the next one always shows at the edge. On the ledge too: when there are more books than fit, the last one you see is cut by the side of the page.
- On a phone held sideways there's one row of pictures, as tall as the room allows, and an open picture runs nearly to the bottom. In Search the people and the occasions are two rows between the field and the bottom edge, with marbles small enough that every name fits and never under 44px, and Sign Out sits at the end of the field (`seats.ts`). There a loose print about to cross the middle of those names fades as it passes.
- The tabs along the bottom always say their year. Where four numbers don't fit, all of them use the last two, the one you're at says the whole year, and the others move over to make room. The row grows under a finger: the tab it's on is wide enough to hit, its neighbors a little less, and the rest give up the room, so every tab stays in sight. The album's cover and its name or year show large above, already loaded, and it all follows the finger as it slides (`strip.tsx`, `swell.ts`). A quick tap opens the tab that was touched, even when the finger rolled a little. With reduced motion the row holds still and the cover and the name still show. A mouse has only the small picture and its date.
- Words wait for the pictures they're about to land.
- **Behind an iPhone's own bar** the page goes on (`web/src/core/under.ts`). Safari floats its bar over the page, but lays a flat color there as soon as something fixed, nearly as wide as the window, touches the bottom edge. So held upright the page is 200px longer than the window, the room is part of it, and it never scrolls. Nothing fixed and that wide may touch the bottom edge, in any view.

## Patterns

- **Where it opens.** On the ledge, at rest, with every album in view. A link to one picture opens that picture.
- **The first look.** The name, the books and the bar are there as soon as the page is, before a single picture. Until its picture comes, a print is blank paper with a pale wash of that picture's color, and the picture comes up on it, each in its own time. Covers first, then the large ones, then the rest of what's in sight. Every print is already in its place, so nothing moves to make room. Never a spinner, a bar or a number.
- **The ledge.** One album for each year (or person, place or occasion), thicker when it's fuller, its cover picture a real print sitting in the window. Its other pictures rise over it in a slowly turning column, taller when there are more.
- **The air.** Everything goes up at once into a wheel in time order, near ones passing close by. It's the only way from one set of books to another.
- **The glass.** One piece of it does all the steering (`web/src/river/glass.ts`, `dock.tsx`). It's drawn in the same picture as the prints, so it really bends what's behind it.
  - *On the ledge* it's three pieces: a round one to look for something, a bar with the four ways the books can be bound (Year, Person, Place, Occasion, and no words before them), and a dark one to play. The bar is in the middle of the page at every width, with the same space around each word. On a small tablet, what you're looking for goes over it, so it stays put. A lens sits on the word that's true. Click a word, or drag the lens to it. While you're looking for something no word is true yet, so the lens steps away. Where there's room, the dark one says Play.
  - *On a phone* the bar has the bottom to itself, and the other two are at the top right, across from the name: Search as a round piece with only its icon (it's said out loud as "Search", and goes dark under a finger), and Play with its word. They leave past the top as the way back comes in, at the same spot upright and beside the name sideways, where Save photo has the corner. A search opens along the top. Its chip lands there with Play still beside it, in the name's place upright and next to the name sideways.
  - *The bar and Safari's* are both pale glass, one right over the other, so they're kept from looking like a pair. Ours is taller, narrower and 38px clear of the edge, and it stands in the books' reflection, which shows over it, under it and on behind Safari's. Sideways there's no room for that, so it's one low row.
  - *In the air* the round one stretches into a field. People, occasions and places wait in glass marbles, each with its own picture. Choose one and it comes to the middle, its pictures light up, and only those come down. A chip keeps its name, with an × that brings everything back.
  - *In a book* the bar flies up and becomes the way back. With a picture filling the screen it's the way out.
  *Typing* gathers what matches in the middle, large enough to look at, around one button that says how many and brings them down. The rest fade. With hundreds of matches they stay in the wheel and light up there.
- **One search.** `/` works the same everywhere: from inside an album everything comes out and goes up. A finished word means that word ("car" isn't a card), a half-typed one finds what it could become. What's said in a film, and a tape's notes, count only when no picture shows the word.
- **It looks at the pictures.** A search is answered by what's in a photo or a film, not by its description. Names, years, seasons, places and occasions in it are exact, and only the rest is a matter of likeness. The best matches sit nearest the middle. When nothing is a clear match it says so and shows nothing: no "closest matches", no scores, no labels.
- **Words first, then a better answer.** The first time, what the words alone find shows at once, and what the pictures show joins behind it when it's ready. After that the answer is in before anything moves.
- **A film opens where it is.** Found by something in it, a film starts a second or two before that moment.
- **Words on glass** stay at 4.5:1 or better over the busiest pictures. The glass takes on more navy or more white as it needs to. With reduced transparency it's nearly solid.
- **Nothing gets lost on the way down.** When most of what matched has no book that way, it lands by year instead.
- **Into a picture and back** is one move. The page is gone into around the picture you chose: everything on it grows together and parts to the sides, and it closes the same way. The closeness levels in between are for pinching, and never flash by on a click.
- **From one album to another far along** is one turn of the page. The pages in between are left out, so nothing flies by.
- **Loose prints.** A picture with no book in this set (nobody's face in it, or a search left it out) isn't hidden. It rises past the top of the room with the others and waits there, so the wall behind the books stays clean. It comes back down when the books change again.
- **Who's shown as a person.** Only people the family has named, anywhere: albums, marbles, search, and what a screen reader says. Other faces stay in the data and are never shown, not even as a description.
- **Whose book.** A picture with several people goes to the named person with the largest face. A face with no name never wins. A picture with nobody named in it stays with the loose prints.
- **Every cover is picked by eye** (`analysis/leads.json`): bright, upright, one clear subject, and about the thing it stands for. After a search, the front is one that plainly shows what was asked for.
- **Whose face.** The cover and the marble use a clear look at someone with room on both sides of them, so nobody's cut off by the window.
- **No birth dates or ages, anywhere.** The app keeps birth dates for calculations and never shows them. A title like "4th birthday party" becomes "birthday party". The site doesn't ask for birth dates. A Birthdays album can show the parties.
- **An open book.** The cover swings open and stands at the left with only its name on it. The pictures land beside it, the cover print first and largest, each with its title under it and no date.
- **The original scan.** Press and hold a restored picture and it shows as it was scanned, until you let go. Moving or a second finger lets go of it, so it never gets in the way of a drag or a pinch.
- **A click on the open picture fills the screen with it,** with a way out always showing, however far in you are.
- **One picture.** As large as the room allows, with the way back, the one before, the one after, Save photo, and a film's own controls. No words over it.
- **Save photo** (`web/src/river/save.tsx`, `keep.ts`) sits across from the way back, in the same drawn glass, its edge in line with the arrow under it. On a phone it's between the arrows, in their kind of glass, and on an upright tablet it's in the same place. Always an icon and its words, since a thumb can't hover. It's never on a picture, so it steps away when you go closer or a picture has the whole screen. A film doesn't have one, and neither does Play.
  - *When it works* the arrow lands and a check is drawn in its place, the words say so, and the glass makes room for them. After 2.2 s it's as it was. With reduced motion it only changes. "Photo saved" is a download, which is what a computer and an Android do. An iPhone and an iPad open their share sheet, where Save Image is. It doesn't say what was done, so after one it's "All done". Closing the sheet says nothing.
  - *When it doesn't,* it says "Didn't save" in the same place, then "Try again". No box comes up.
  - *The file* is the largest this copy of the site has, as it's shown, with nothing in it but the picture. It's named for what the site already says: the year ("About 1969" when it's a guess) and the title, or only the year for a birthday.
- **A film begins at its still,** so the picture you touched simply starts to move. When only 8 seconds or less are left there, or a search opened it at certain words, it begins at another shot. Then the picture goes dark first and the film comes up out of it, over 0.6 s. Two shots are never mixed. Play does the same.
- **Back is one step out,** the same for Escape, the browser's Back button and the glass: a picture goes back to its album, an album to the ledge, and only then does Back leave the site. **Opening the page again** finds the same books, the same album and the same picture. That's kept in the browser's own history for that tab, so a new visit always starts from the ledge.
- **The way back** is one piece of glass beside the name (at the top right on a phone), and says where it goes: "All Years", "Back to Christmas". On a phone it's just the album's name.

## Motion

- **Springs, never fixed clocks,** for anything a hand can touch (`web/src/core/spring.ts`).
- **Zoom is a position, not an animation.** From every picture to one face, with nothing swapped on the way. At depth 0 a print is pixel for pixel where the page puts it, which is why landing never jumps (`web/src/river/air.ts`).
- **They leave in a stream, not all at once** (`turnOf`), and take a second or two each way. The first two times it's a show, and after that it's quicker.
- **The hand moves air.** Prints near the pointer open out and face you, and a quick move carries them a little.
- **One swipe turns one picture,** however hard it was.
- **Opening a picture:** a spring of 0.46 to 1.1 s, depending on how much bigger it gets. Escape goes back to the same place. The words under a picture open it too.
- **Play is an album, played** (`web/src/river/reel.ts`). The one in the middle comes off the ledge, the lights go down behind it, it opens, and its first picture comes up off the page to fill the screen. It goes through that album in order, photos and films together, then shuts, and the next one slides in and opens. What's in it is 4 to 20 pictures: the ones chosen by eye, or the best of what's there (`stops.ts`). A picture marked weak never stops here.
  - *Two moves, two kinds of control.* An arrow at either side is one picture. The small ledge along the bottom is every album, with its name under it, and the one that's playing stands taller with a line that fills. Never put an arrow on a year or a year on an arrow. While an album is in the middle, the arrows go: there's no picture for them to mean.
  - *Nothing covers the picture.* When the controls come, it steps back to make room for them. They come when the mouse moves or on a tap, leave after 2.6 s, and stay while it's paused.
  - *It's all springs* (`at`, `open`, `p`, `out`), so any press in the middle of a move only gives them somewhere else to go. Three quick presses are three albums on, and it doesn't stop at the ones between.
  - *The cover's own print goes round with the cover.* The picture that comes up is the one on the page behind it, and it stays there until the cover is out of its way.
  - *Leaving* puts back the album you were watching, not the one you began with. From an open page or picture, it goes back to that page.
  - A photo has 5.4 s and a slow push in, under 5% in all. A film has 9 to 20, and stops where nobody's in the middle of a word. Its sound comes up over 0.7 s and leaves over 0.35 s. What's said in it is written under it, since old tape is hard to hear, and a swear in those words is left out, since it's nearly always the computer mishearing.
  - No titles, dates or counts over a picture. It's the one place that's dark.
  - With reduced motion nothing travels: it goes dark for a moment, and there's the next picture.
- **At rest** the columns turn very slowly, and stop after 45 seconds with nobody there. With reduced motion nothing drifts, and a move is a 0.3 s fade.

## Sound

- Every film plays at about the same loudness (-24 LUFS), worked out ahead for each scene. A faint tape is only raised until its hiss would show.
- Nothing starts or stops with a click. Sound comes up over 0.6 s, leaves over 0.25 s, and dips for a jump.
- A tape with sound on one side plays in both ears.

## By keyboard, and by ear

- **A navy ring is around what Enter opens:** a book on the ledge, a picture in an album. The arrows go one at a time, down each column and then the next. It's there once the keys are in use, and gone as soon as a hand moves.
- **It's said out loud too:** what the ring is on, the picture that's open, and the one Play has got to. A picture is its title, its date and which one of its album it is, so two in a row never sound the same.
- **The whole screen:** a picture keeps its arrows, and a film what works it, while a hand's moving. Twice on a film gives it the whole screen and it plays on.
- **A silent film never has a sound button.**

## Checking it

`scripts/motion.mjs` replays a hand and logs every frame. `scripts/perf.mjs` holds loading, late frames, memory and rest to limits, on a laptop or a phone. `scripts/sound.mjs` records what's really played. `scripts/walk.mjs` goes through everything by keyboard. `scripts/first.mjs` opens the page with every picture held back, and clears a search three ways, in Chromium or Safari's engine. `scripts/again.mjs` covers a reload, names in Play, silent films, the whole screen, the ring and the words under a picture, all at once or a part at a time. `scripts/play.mjs` does everything Play does, by mouse, trackpad, finger and keys. `scripts/blocked.mjs` checks films when the browser won't allow sound before a click. `scripts/webkit.mjs` runs the main paths in Safari's engine. `scripts/phone.mjs` goes through every view on nine phones, upright and sideways, and says what overlaps, falls off, is too small to press, or would bring back Safari's flat color. `scripts/save.mjs` saves photos from either copy of the site and reads what's in the files.

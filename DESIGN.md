# Design

## Brand

**Precedence.** What the person asked for, then a reference they gave, then this section, then anyone's defaults.

**Idea.** Every picture is one loose print, and every print has an album it goes home to.
**The one rule.** A print never appears and never goes away. It only moves: out of a book, into the air, into another book, up to your face. If a move can't be shown as prints going somewhere, it's the wrong move.
**Attributes.** Quiet (never loud or childish). Well made (never glossy or fake-worn). Light on its feet (the fun is in how things move, not in how they're decorated).
**Name.** The family's own, from `library/settings.json`. Without one it says "Family Photos".
**Borrowed from.** Cloth-bound albums: dyed book cloth, gilt page edges, a window in the cover, a stamped title, a silk ribbon.
**The loud thing.** The pictures. Nothing the interface draws competes with them.

**Mark.** A navy album with its ribbon.
**Voice.** Warm, short, certain only when it's certain. Sentence case. "About June 1969", "Nothing from 1974 to 1997 yet". Never "assets", "media", "content", "library" or "archive" on a button.

**Motion principles.** The hand leads (a move starts within two frames and can be caught at any point). Things keep their identity (the one rule). The lights go down when the pictures are what you're looking at: in the air, and one at a time.

**Anti-references.** The dark photo viewer (near-black, system font, pills, equal squares) and the bright toy box (primary colors, fat numbers). Both were earlier versions, and both were wrong.
**Never.** Cream paper, sepia, fake scuffs, tape reels, loupes, hairlines everywhere, tracked capitals, a bar of links across the top.

## Color

| Token | Value | Where |
|---|---|---|
| Wall | `#e9eef2` | Behind the ledge, a little lighter in the middle |
| Table | `#fafbfc` | Behind pictures once a book is open |
| Dusk | `#101c2e` | When everything's in the air |
| Open | `#0f1826` | Around one open picture |
| Dark | `#07090d` | A picture left alone, and Play |
| `--navy` | `#152238` | Words and the main button |

Ten cloths, in `web/src/core/look.ts`: claret, straw, navy, chalk, bottle green, sage, Nile blue, shell, slate blue and lawn, each with its own foil and ribbon. A year takes its cloth from its last digit, so it never changes. Books for people, places and occasions are dyed in the order they stand. A pale cloth takes a dark stamp, a dark cloth a pale one.

## Type

- **Goudy** (Sorts Mill Goudy) for the name, titles, covers and every choice made in words.
- **Hanken Grotesk** for what you read or press, 15px and up.
- **Six sizes, `--f1` to `--f6`, set once in `web/src/river/look.css`.** Nothing sets a size of its own. All six step down together on a phone and up on a very wide screen.

| Token | Where | On a laptop |
|---|---|---|
| `--f1` | The family's name | 40 to 84px |
| `--f2` | A page's title | 32 to 54px |
| `--f3` | A number that matters | 28px |
| `--f4` | Choices and titles, in Goudy | 21px |
| `--f5` | Reading | 17px |
| `--f6` | Small print | 15px |

- **Three weights.** Goudy 400, Hanken 450 to read and 550 to press. Never a slanted Goudy: there's no real italic, so the browser fakes one.
- Both are open fonts served from here, with their licenses beside them in `web/src/fonts/`.

## Light

One light for everything: high on the left. `sun` in `web/src/river/glass.ts` is `(-0.39, -0.92)`, and every shadow falls down and a little right.

- **A print lying down** has a thin line of shadow where it touches. One that's lifted has a soft one that moves away from it.
- **Glass on a pale ground** is drawn by one dark edge, lit only where the light meets it. A second line inside the edge makes it look like molded plastic. On a dark ground it's drawn by its bright edge.
- **The ledge** is one polished surface with no line across it. What stands on it shows in it, fainter where there are words.
- **A picture is cut square.** Only a slide mount's window has round corners.

## Lining up

- The name, the first book and the count share a left edge. The bar is centered on the page.
- The menu button is level with whatever's across from it: the name at home, the way back in a book.
- The arrows sit just over the two ends of the tabs, never on a picture or the book.
- On a phone the count has clear space between the ribbons and the search glass, even when it takes three lines.
- Marbles in a row rise and fall together, so a row is always level.
- A column's large prints stay over their own book.
- A book's list sits on even rows, opens up when there's room, and a second line is indented.
- Words wait for the pictures they're about to land.

## Patterns

- **The ledge.** One album for each year (or person, place or occasion), thicker when it's fuller, its cover picture a real print sitting in the window. Its other pictures rise over it in a slowly turning column, taller when there are more.
- **The air.** Everything goes up at once into a wheel in time order, near ones passing close by. It's the only way from one set of books to another.
- **The glass.** One piece of it does all the steering (`web/src/river/glass.ts`, `dock.tsx`). It's drawn in the same picture as the prints, so it really bends what's behind it.
  - *On the ledge* it's three pieces: a round one to look for something, a bar that says how the books are bound, and a dark one to play. A lens sits on the word that's true. Click a word, or drag the lens to it.
  - *In the air* the round one stretches into a field. People, occasions and places wait in glass marbles, each with its own picture. Choose one and it comes to the middle, its pictures light up, and only those come down. A chip keeps its name, with an × that brings everything back.
  - *In a book* the bar flies up and becomes the way back. With a picture filling the screen it's the way out.
- **Words on glass** stay at 4.5:1 or better over the busiest pictures. The glass takes on more navy or more white as it needs to. With reduced transparency it's nearly solid.
- **Nothing gets lost on the way down.** When most of what matched has no book that way, it lands by year instead.
- **Loose prints.** A picture with no book in this set (nobody's face in it, or a search left it out) isn't hidden. It drifts, pale, behind the rest.
- **Whose book.** A picture with several people goes to whoever's face is largest. Named people stand first. Someone not named yet has a plain description on the cover, never a guess.
- **An open book.** The cover swings open and becomes the panel on the left, with what's in it as a list. The pictures land beside it, the cover print first and largest.
- **A click on the open picture fills the screen with it,** with a way out always showing, however far in you are.
- **One picture, with its page.** As large as the room allows, words and actions beside it (under it on a phone), and what comes before and after shown as pictures.
- **How sure we are.** A worked-out date has a dashed underline, like pencil. A known one is plain.
- **The way back** is one piece of glass beside the name (at the top right on a phone), and says where it goes: "All years", "Back to Christmas".

## Motion

- **Springs, never fixed clocks,** for anything a hand can touch (`web/src/core/spring.ts`).
- **Zoom is a position, not an animation.** From every picture to one face, with nothing swapped on the way. At depth 0 a print is pixel for pixel where the page puts it, which is why landing never jumps (`web/src/river/air.ts`).
- **They leave in a stream, not all at once** (`turnOf`), and take about a second each way.
- **The hand moves air.** Prints near the pointer open out and face you, and a quick move carries them a little.
- **One swipe turns one picture,** however hard it was.
- **Opening a picture:** 0.45 to 0.95 s, depending on how far there is to go. Escape goes back to the same place.
- **Play:** a slow push in on each picture, under 5% in all. Dark for a breath between pictures of one year. A new year begins with the front of its album rising over everything, then lifting away. Its title sits inside the picture or beside it, never across the edge, and leaves after five seconds.
- **At rest** the columns turn very slowly, and stop after 45 seconds with nobody there. With reduced motion nothing drifts, and moves are immediate.

## Sound

- Every film plays at about the same loudness (-24 LUFS), worked out ahead for each scene. A faint tape is only raised until its hiss would show.
- Nothing starts or stops with a click. Sound comes up over 0.6 s, leaves over 0.25 s, and dips for a jump.
- A tape with sound on one side plays in both ears.

## Checking it

`scripts/motion.mjs` replays a hand and logs every frame. `scripts/perf.mjs` counts late frames. `scripts/sound.mjs` records what's really played. `scripts/walk.mjs` goes through everything by keyboard.

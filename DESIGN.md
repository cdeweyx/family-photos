# Design

## Brand

**Precedence.** What the person asked for, then a reference they gave, then this section, then anyone's defaults.

**Idea.** Your family is a shelf of boxes, and every picture is still in the thing it came in.
**Attributes.** Bright (never dim or solemn). Handmade (never glossy or fake-worn). Plain (never clever where a person has to act).
**Name.** The family's own, from `library/settings.json`. Without one it says "Family Photos".
**Borrowed from.** Film cartons and slide trays: a flat color, one band, one number as wide as the box.
**The loud thing.** The year. Its number stretches to fill its box. Nothing else on a screen gets to be that big, except an age on Same age.

**Mark.** A slide mount standing up, its window empty, with a tomato dot in the corner where the lab wrote the number.
**Voice.** Warm, short, certain only when it's certain. Sentence case. "About June 1969", "Nothing from 1974 to 1997 yet. If a box turns up, it goes here." Never "assets", "media", "content", "library" or "archive" on a button.

**Motion principles.** The hand leads (a move starts within two frames and can be caught at any point). Things keep their identity (a picture is the same object from the shelf to full screen). The lights go down for one picture (it comes out of its mount as it opens, and after five quiet seconds everything else leaves).

**Anti-reference.** The dark photo viewer: near-black everywhere, system font, pills, a grid of equal squares. That was the first version. Dark is for looking at one picture, never for finding one.
**Never.** Cream paper, sepia, fake scuffs, tape reels, loupes, gloss, glass, gradients behind words, tiny tracked capitals, pill buttons, more than one band on a box.

## Color

| Token | Value | Where |
|---|---|---|
| `--wall` | `#a9cddc` | Behind the shelves and people |
| `--table` | `#e9f0f3` | Behind pictures once a box is open. Cool and nearly neutral, so skin keeps its color |
| `--paper` | `#fbfdfd` | Boards, mounts, cards and panels |
| `--room` | `#131a3c` | Same age, and the loose shelves of places and traditions |
| Open | `#0c101f` | Around one open picture |
| Dark | `#08090d` | A picture left alone, and Play |
| `--navy` | `#17204a` | Words, and the way back |
| Tomato | `#e5402b` | Where you are, and the dot in the mark. The Play button is `#d6341e`, so white words on it can be read |
| Yellow | `#ffc020` | Tell the story, and names on faces |

Year colors go by the year's last digit (`web/src/core/palette.ts`), so two in a row never look alike. A year's color follows it everywhere: its box, the stripes on its mounts, its label on a tape, its card in Play, its block on the shelf below.

## Type

- **Anybody** for the name, years, titles and ages. It stretches, and that's the point: a year fits its box by getting wider, never by shrinking.
- **Familjen Grotesk** for everything you read or press, 15px and up.
- Both are open fonts served from here, with their licenses beside them in `web/src/fonts/`.
- Set Anybody's width with `font-variation-settings: 'wdth' N`. The build folds `font-stretch` into `font` and drops it.

## Patterns

- **Shelves.** One box a year, wider when it's fuller. The cover takes about 70% of the front. A long gap ends a shelf and says so on the board. The last board says how much there is and what to do.
- **An open box.** The box's own face on the left with a list of what's in it, then the pictures laid out on the table: the cover first and largest, one for each other moment. A moment with more in it lies on a small stack. On a phone the box is only its spine, with the number turned.
- **What it came in.** Slides are in card mounts, film has a sprocket hole, tapes have a shell and a label, prints have a white border. The original's edges are never covered by it. It's for the table only: an open picture is out of its mount, since in blind tests anything around it took from it.
- **One picture.** The picture as large as the room allows, words and actions beside it (under it on a phone), and what comes before and after shown as pictures. One action is lit, telling the story. The rest are plain words.
- **How sure we are.** A worked-out date has a dashed underline, like pencil. One that was stamped or written down is a violet stamp.
- **The way back** is one navy button, always beside the name, and says where it goes: "All years", "Back to 1973".
- **Loose shelves.** Places and traditions stand on dark boards with the lights down, each year named along the edge: one large picture, then small ones two high.
- **The years below** are the same boxes, small. On a phone they're all one width, so each has room for its number, and they leave when a picture opens. The open one stands a little out of the row. Drag anywhere along them.
- **On a phone** a moment is a column: the best picture across the screen, a few under it, then its name.

## Motion

- **Springs, never fixed clocks,** for anything a hand can touch. They start gently, and can be caught and turned around at any point (`web/src/core/spring.ts`).
- **Zoom is a position, not an animation,** and it's even: each frame makes the picture you're heading for bigger by about the same share.
- **One swipe turns one picture,** however hard it was.
- **Opening a picture:** 0.45 to 0.95 s, depending on how far there is to go. Escape goes back to the same place.
- **Play:** a slow push in on each picture, under 5% in all. Dark for a breath between pictures of one year. A new year begins with the front of its box rising over everything, then lifting away. Its title sits inside the picture or beside it, never across the edge, and leaves after five seconds.
- **Reduced motion:** movement becomes a short crossfade, the opening is skipped, and films hold still until opened.

## Sound

- Every film plays at about the same loudness (-24 LUFS), worked out ahead for each scene. A faint tape is only raised until its hiss would show.
- Nothing starts or stops with a click. Sound comes up over 0.6 s, leaves over 0.25 s, and dips for a jump.
- A tape with sound on one side plays in both ears.

## Checking it

`scripts/motion.mjs` replays a hand and logs every frame. `scripts/perf.mjs` counts late frames. `scripts/sound.mjs` records what's really played. `scripts/walk.mjs` goes through everything by keyboard.

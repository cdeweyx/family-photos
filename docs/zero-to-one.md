# Family Photos: where it stands

**What it is.** One person's family archive as a single place you move through: left to right is time, in and out is closeness. It runs on one Mac and nowhere else.

**The loop.** Open it, see one picture, watch it turn out to be one of thousands. Grab any year. Go closer until one picture fills the room. Home movies play when you land on them. Tell it who someone is, and it can show you two childhoods side by side.

## Decisions

| Decision | Why |
|---|---|
| Space along the timeline follows how many pictures there are, not the calendar | Most of the archive is two years, and there are decades with nothing. True-scale time would be all empty space and one solid wall |
| A year is a leaf of pictures, and inside it every moment is a leaf too, led by its clearest face | Critics lost the thread inside a busy year, when it was a wall of equal squares. Now each step in shows the same shape, closer, with names on it |
| Every step closer makes the chosen picture bigger | It once got smaller on the way in, and people felt they'd missed |
| A picture goes by its moment's title | Someone looked at each moment. The computer's description of one photo is kept, folded away |
| Search shows what's in the picture first, and offers what's only said | "Snow" is said on plenty of green lawns |
| Five whole levels of closeness, with everything in between worked out live | Each resting level can be laid out with care, and a pinch still never cuts |
| The picture under your fingers never moves while you zoom | It's what keeps you from getting lost |
| Every picture stays on the graphics card at 64 px, all the time | Scrubbing never shows a hole. Sharper ones arrive over the top |
| Originals are played and shown straight from their folder, read-only | No second copy of 28 GB of video |
| Analysis is files in one library folder, and the app reads one catalog file | It can stop, crash and restart anywhere, and the app never depends on it running |
| Edits are an append-only list laid over the catalog | Undo is another line. Rebuilding the catalog never loses what was typed |
| Dates carry a confidence and a reason in plain words | A guess that looks certain would spoil every date that is |
| No one has a name until they're named in the app | Matching faces is guessing |
| Play goes year by year on its own, starting with the season it is now | It's how a family would actually watch: sit down, press one button. In December it opens on Christmas |
| Stories can be told out loud, and Play uses the recording | The people who know the stories would rather talk than type, and the voice is worth keeping too |
| "Same age" holds two faces still and changes everything around them | Lining up the eyes is what makes the likeness visible |
| Descriptions written by a computer say so | Same rule as dates: a guess never dresses up as a fact |
| Restoration only changes color, contrast and dust, and the original is one tap away | Anything invented would make it a different picture |
| Damaged tape stays in, drawn dark and small | Some of it still has sound worth hearing |
| A small server with no packages, on 127.0.0.1, that only accepts ids | Nothing in a request can name a file |

## The three directions

Three timelines were built on the real pictures. See `docs/directions.md` for how each was judged and what the winner borrowed.

- **River** (`/`): the whole life as one band of pictures, thicker where more of it was photographed.
- **Flight** (`/flight.html`): time is depth, and scrubbing is flying.
- **Projector** (`/projector.html`): one picture in a dark room, with time under your hand.

## Where it stands

Built and running from the main checkout. Next is Conor's: who's who, then real birthdays, then stories.

## Known soft spots

- Descriptions and titles for photos come from a small model on this Mac. They're often plain and sometimes wrong.
- Slide dates are mostly "about", worked out from film rolls, candles on cakes, seasons and clothes.
- The tapes are 640 by 480 and some are damaged. Nothing was done to hide that.
- Transcripts mishear names, so search by a spoken name can miss.

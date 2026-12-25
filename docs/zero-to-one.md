# Family Photos: where it stands

**The goal, in Conor's words.** Every screen is judged against it.

> "I have decades of our family's photos and films. I want to open one beautiful place, see our whole life at once, and fall into it. The pictures should do the talking. Right now the site talks over them: captions, counts, buttons and features I don't need, and a background that changes color on me. It feels like software showing off. Strip it down to our pictures and an easy way through them, so polished that Dad gets it without help and I'm proud to show anyone."

**What it is.** One person's family archive as a single place you move through: left to right is time, in and out is closeness. It runs on one Mac and nowhere else.

**The loop.** Open it and see every album at once, with the pictures over them. Open any album. Go closer until one picture has the room to itself. Home movies play when you land on them. Send everything up into the air, and it comes down again by person, place or occasion.

## Decisions

| Decision | Why |
|---|---|
| Space along the timeline follows how many pictures there are, not the calendar | Most of the archive is two years, and there are decades with nothing. True-scale time would be all empty space and one solid wall |
| A year is a box on a shelf, and inside it every picture is in the thing it came in | The first look (near-black, a system font, a grid of squares) read as a demo. Four new ones were drawn on the real pictures and three critics ranked them blind. The shelf of boxes and the light table came first and second, so this is both |
| One pale wall at every depth | A room that flipped to navy in the air and around an open picture felt like three different sites. Pictures had scored better on dark (28 of 39 blind comparisons), so an open one wins that back with size, space and a wide soft shadow. Only Play is dark |
| It opens on the ledge, at rest | The opening zoomed in before anyone knew where they were |
| An open picture has no words | A title, a date and a computer's description talked over it. They're kept, and search still uses them |
| The site only shows. Naming, dates and stories happen in chat | Naming faces, telling stories, favorites, a details panel and "same age" were all features to learn, and Dad needs none of them |
| Someone picked every lead picture by eye | A score finds sharp faces, not the picture you'd stop on. Of 70 changed leads, three blind critics preferred the new one for 48. The other 22 went back |
| Every step closer makes the chosen picture bigger | It once got smaller on the way in, and people felt they'd missed |
| A picture goes by its moment's title, in the few places one shows | Someone looked at each moment. The computer's description of one photo is kept for search |
| Search shows what's in the picture, and turns to what's said only when nothing shows it | "Snow" is said on plenty of green lawns |
| Search goes by the pictures themselves, and by exact names, years and places | The descriptions are often plain and sometimes wrong, and "kids flying kites" found nothing unless one said just that |
| A small text model made for these pictures answers a search, not the big one it learned from | The big one holds 1.4 GB of memory. The small one is a few megabytes and runs in the page, so it works the same online and what's typed never leaves the browser |
| One search, up in the air | A second box inside albums looked and worked differently. One way in is one thing to learn |
| Five whole levels of closeness, with everything in between worked out live | Each resting level can be laid out with care, and a pinch still never cuts |
| The picture under your fingers never moves while you zoom | It's what keeps you from getting lost |
| Every picture stays on the graphics card at 64 px, all the time | Scrubbing never shows a hole. Sharper ones arrive over the top |
| Films play at one loudness, worked out ahead for each scene | They ranged over 15 dB, so the next one was either a whisper or a shout |
| Originals are played and shown straight from their folder, read-only | No second copy of 28 GB of video |
| Analysis is files in one library folder, and the app reads one catalog file | It can stop, crash and restart anywhere, and the app never depends on it running |
| Edits are an append-only list laid over the catalog | Undo is another line. Rebuilding the catalog never loses what was typed |
| Dates carry a confidence and a reason in plain words | A guess that looks certain would spoil every date that is |
| Only people the family has named appear as people | Matching faces is guessing, and a stranger's face with a made-up description isn't family |
| Birthdays are saved and never shown | They're there to work out dates with, not to read |
| Play opens an album and goes through it, then the next | It's how a family would actually watch: sit down, press one button. It once ran all the years together, with one Next that meant a picture some of the time and a year the rest, and nobody could tell which. Shown cold, people read arrows as pictures and small albums as years, so that's what they are. A person, a place or an occasion works the same way |
| Restoration only changes color, contrast and dust, and the original scan is kept (press and hold the picture to see it) | Anything invented would make it a different picture |
| Cloth albums, picked from three live looks (a green room and bare white were the others) | The bright toy-box brand was wrong for a family. Fun belongs in the motion |
| Every picture is one loose print, and the first version's swarm is prints between albums | It joins the two things that worked, and turns moving between years, people, places and occasions into the same move |
| No menu. The pictures go up and come down in other books | A bar of links is a website. Being asked "which books?" is the album itself |
| A picture lives in one book at a time, and goes to whoever's face is largest | The same print in two places at once would break the one rule |
| The navigation is one piece of glass that changes shape, not a menu | It stays out of the pictures' way, and there's one thing to learn |
| One light, five type sizes, one set of edges | Everything was borrowed from real things but lit and measured separately, so it read as effects. Two critics who didn't know which was which picked the version with these rules in 11 of 11 comparisons, and a third picked the last round of fixes in 5 of 5. The critics were AI |
| The books of birthdays, holidays and trips are bound by "occasion" | It says what's in them more plainly than "tradition". The catalog still calls it `tradition` inside, so nothing saved had to change |
| Damaged tape stays in, drawn dark and small | Some of it still has sound worth hearing |
| A small server with no packages, on 127.0.0.1, that only gives out the catalog, the name, pictures by id and captions | Nothing in a request can reach another file, even one in the library folder |

## The three directions

Three timelines were built on the real pictures and scored blind by three critics.

- **River** (8.0, 7.6, 8.0) won, and is this site. It's the only one that shows a whole life and a single afternoon in the same space. It began as one band of pictures and is now a ledge of albums.
- **Flight** (7.5 from all three): time was depth, and scrubbing was flying. You couldn't see where you were in a life.
- **Projector** (4.6, 4.4, 4.6): one picture in a dark room. Handsome, with little to explore. Play came from it.

The two that lost are deleted. They're in git at `f52b1c1`.

## Where it stands

The simplified site is running from the main checkout: albums, the glass, one room, one picture at a time.

## Known soft spots

- Descriptions and titles for photos come from a small model on this Mac. They're often plain and sometimes wrong.
- Slide dates are mostly "about", worked out from film rolls, candles on cakes, seasons and clothes.
- The tapes are 640 by 480 and some are damaged. Nothing was done to hide that.
- Transcripts mishear names, so search by a spoken name can miss.

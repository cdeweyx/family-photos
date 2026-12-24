# Design

**The pictures are the color, and the interface stays quiet.** Everything else follows from that.

- **Ground:** near-black `#090909`, one theme. Pictures throw a little of their own light on it.
- **Ink:** warm white at three strengths (`--ink`, `--ink-2`, `--ink-3`). No accent color. A favorite's heart is the only colored mark.
- **Type:** the system font. Place and date at 24px/600, everything else 13 to 17px. Numbers are tabular.
- **Words:** plain, sentence case, and only as sure as the evidence: "About 1969", "July 2002", "July 4, 2002".
- **Corners:** 1.5px on tiny tiles, up to 5px on an open print, 8 to 18px on controls and panels.

## Patterns

- **Leaves:** a year is a leaf of squares, widest around the middle, with its best faces large. Inside, each moment is one too: its clearest face at four squares, more people at two, things and views at one. The name and date sit under it.
- **Shelves** (places, traditions): the same pictures in rows, each led by one large cover. Choosing one narrows the river to it.
- **Words on pictures** sit on a short dark fade at the bottom of the picture itself, never over its neighbors.
- **Open picture:** up to four pill buttons and two icons under it. They fade when your hands are still, and stay away while you're looking around inside.
- **Cards** (naming, telling a story) open right by the picture and never cover a face they're asking about.
- **Notes** ("Saved") sit above the strip, and move to an edge on pages with buttons in the middle. They always offer Undo when there's something to undo.
- **Play:** nothing but the picture, its title and its date. The words leave after a few seconds.

## Motion

- **Springs, never fixed clocks,** for anything a hand can touch. Critically damped. They can be caught and turned around at any point (`web/src/core/spring.ts`).
- **Zoom is a position, not an animation.** Every tile's place is worked out from how close you are, so a pinch can stop anywhere.
- **Rearranging:** 0.75 s, starting nearest the middle, up to 0.28 s of stagger.
- **Opening a picture:** 0.45 to 0.95 s depending on how far there is to go. Escape goes back to the same place.
- **Play:** a slow push in on each picture, under 5% in all. A dip to black between pictures of one year. It only pulls out and flies when the year changes.
- **Films stir** near the middle of the screen or under the pointer, and rest otherwise.
- **Reduced motion:** movement becomes a short crossfade, the opening is skipped, and films hold still until opened.

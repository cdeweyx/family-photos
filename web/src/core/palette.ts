// Every year has a box of its own color, and everything that came out of it wears that color too.
export const INK = {
  navy: '#17204a', cobalt: '#2350c8', sky: '#6cbbe4', teal: '#0b7a80', green: '#178a4c', forest: '#0c4f3f',
  yellow: '#ffc020', orange: '#f5822a', tomato: '#e5402b', magenta: '#c9246b', white: '#f7f9f8',
} as const
type Ink = keyof typeof INK
export interface Coat { box: Ink; lid: Ink; band: Ink; ink: Ink; lidInk: Ink }
const coat = (box: Ink, lid: Ink, band: Ink, ink: Ink, lidInk: Ink): Coat => ({ box, lid, band, ink, lidInk })
/** By the last digit of the year, so two years in a row never look alike. */
const COATS = [
  coat('tomato', 'navy', 'yellow', 'white', 'white'),
  coat('yellow', 'tomato', 'white', 'navy', 'white'),
  coat('navy', 'orange', 'tomato', 'white', 'navy'),
  coat('orange', 'white', 'yellow', 'navy', 'navy'),
  coat('forest', 'yellow', 'green', 'white', 'navy'),
  coat('teal', 'white', 'navy', 'white', 'navy'),
  coat('white', 'tomato', 'sky', 'navy', 'white'),
  coat('magenta', 'yellow', 'navy', 'white', 'navy'),
  coat('cobalt', 'white', 'navy', 'white', 'navy'),
  coat('green', 'navy', 'yellow', 'white', 'white'),
]
export const coatOf = (year: number) => COATS[((year % 10) + 10) % 10]
export const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]

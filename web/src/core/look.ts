// Three ways the brand could go, on the same pictures and the same behavior. ?look= picks one.
export type LookId = 'albums' | 'club' | 'white'
const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('look')
export const LOOK: LookId = asked === 'club' || asked === 'white' ? asked : 'albums'

export interface Cloth { base: string; foil: string; ribbon: string; light?: boolean }
const c = (base: string, foil: string, ribbon: string, light = false): Cloth => ({ base, foil, ribbon, light })
/** Book cloth, dyed. By the last digit, in an order where neighbors sit well together. */
const CLOTHS: Cloth[] = [
  c('#6d2430', '#f0dcc0', '#e8a79c'),        // 0 claret
  c('#b98f4a', '#fffaf0', '#22395a'),        // 1 straw
  c('#1d3251', '#eedcb8', '#dd5f35'),        // 2 navy
  c('#dfe4e4', '#1b2f4c', '#dd5f35', true),  // 3 chalk
  c('#1f4537', '#eedcb8', '#e8a79c'),        // 4 bottle green
  c('#7e8f86', '#ffffff', '#6d2430'),        // 5 sage
  c('#adc5cf', '#1b2f4c', '#dd5f35', true),  // 6 nile blue
  c('#dcb7ae', '#5a1c2a', '#1f4537', true),  // 7 shell
  c('#46658b', '#f4ead2', '#eebf55'),        // 8 slate blue
  c('#3b5f49', '#f0dfbc', '#eab4a8'),        // 9 lawn
]
export const clothOf = (year: number) => CLOTHS[((year % 10) + 10) % 10]

export const ROOMS: Record<LookId, { wall: string; table: string; room: string; open: string; dark: string }> = {
  albums: { wall: '#eef2f5', table: '#fafbfc', room: '#16263b', open: '#0f1826', dark: '#07090d' },
  club: { wall: '#1a4238', table: '#1a4238', room: '#143229', open: '#0d221c', dark: '#060b0a' },
  white: { wall: '#ffffff', table: '#ffffff', room: '#10161d', open: '#0d1117', dark: '#05070a' },
}

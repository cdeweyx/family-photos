/** One photo ('p') or one film or tape scene ('s'). Short keys because there are thousands. */
export interface Item {
  id: string
  k: 'p' | 's'
  w: number
  h: number
  /** Partial ISO date, and what it spans in days since 1900. */
  d: string
  t: number
  t2: number
  /** 5 the family confirmed it, 4 exact, 3 strong, 2 the month or year is likely, 1 a guess, 0 nothing to go on. */
  conf: number
  ev: string[]
  q: number
  c: string
  src: string
  /** 0 to 1: how well a face can be seen in it. */
  face?: number
  fx?: number
  fy?: number
  name?: string
  /** Where a scene's title came from. */
  ns?: string
  cap?: string
  tags?: string[]
  scan?: string
  /** A restored version exists. */
  r?: 1
  rot?: number
  bad?: 1
  dup?: string
  v?: string
  a?: number
  /** Online each scene is a file of its own, so `a` is 0 there and this is when it started on the tape. */
  at?: number
  /** Online only: which version of its files this is. */
  z?: string
  b?: number
  flip?: 1
  /** Which frame of the flipbook is the still, when it's one of them. */
  fs?: number
  /** The second of the video the still was taken from. */
  pt?: number
  /** Picked by eye to stand for its year, a higher number first. -1 is never shown large. */
  star?: number
  /** Picked by eye for Play to stop at. */
  pl?: 1
  dmg?: 1
  /** The story behind it, in the family's words. */
  story?: string
  /** The story told out loud, oldest first. Files are in library/stories/. */
  voices?: { file: string; secs: number; at?: string }[]
  group?: string
  notes?: string[]
  /** What people say in this scene, for search. */
  said?: string
  quiet?: 1
  /** Decibels that bring this scene to the same loudness as the rest. */
  db?: number
  /** Only one side of the tape has sound. */
  mono?: 1
  hidden?: boolean
  loved?: boolean
  /** 1 when the footage is interlaced tape. */
  comb?: 1
  /** Shares of the playing video to leave out at each edge (left, top, right, bottom), so it lines up with its still. */
  trim?: [number, number, number, number]
}
export interface Moment {
  id: string
  from: number
  to: number
  hero: string
  t: number
  t2: number
  conf: number
  title?: string
  /** 'spreadsheet', 'looking' (a machine or I described it) or 'you'. */
  ts?: string
  place?: string
  tradition?: string
}
export interface Video { id: string; src: string; dur: number; silent: boolean }
/** A group of faces that look like one person. No name until the family gives one. */
export interface Person { id: string; name?: string; /** Plain words for someone not named yet: "The juggler in the red hat". */ label?: string; /** Birth date worked out from evidence, with the reason. */ bornGuess?: string; bornWhy?: string; kid?: 1; era: 'slides' | 'tapes' | 'camera'; faces: FaceRef[]; hero: string; /** The picture for the front of their book, picked by eye. */ front?: string; born?: string; also?: string[]; /** Groups that may be the same person, best first. */ maybe?: string[]; askAt?: number; /** Face ids across the years, in order. Each has a portrait. */ run?: string[] }
/** box is x, y, w, h and eyes is left x, left y, right x, right y, all as shares of the picture. */
export interface FaceRef { id: string; item: string; box: [number, number, number, number]; eyes?: [number, number, number, number]; q?: number; at?: number; /** A frame of tape with its own picture, and when it happens in the video. */ still?: string; t?: number }
/** Pictures that come back: an occasion or a place, by item id. */
export interface LaneData { key: string; label: string; sub?: string; items: string[]; /** The picture for the front of its book, picked by eye. */ front?: string }
/** A year whose folders have nothing in them. */
export interface Gap { year: number; folders: number }
export interface Catalog {
  made: string
  micro: { stamp: string; pages: number; cell: number; page: number }
  items: Item[]
  moments: Moment[]
  videos: Video[]
  people: Person[]
  gaps: Gap[]
  traditions?: LaneData[]
  places?: LaneData[]
  about?: About
  /** Good first pictures for the opening. One with a month waits for its season. */
  openers?: { id: string; month?: number }[]
}

/** What's missing or uncertain, in plain words, for the page that says so. */
export interface About { counts: Record<string, number>; empty: string[]; unreadable: { what: string; why: string }[]; notFound: string[]; notes: string[] }

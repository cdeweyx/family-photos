import { expect, test } from 'vitest'
import { assets, collection, type Scene } from '../demo/catalog.ts'
import scenes from '../demo/manifest.json' with { type: 'json' }
import { mediaUrl, sheetUrl, useLibrary, videoUrl } from '../web/src/static/media.ts'
import { bound } from '../web/src/river/binding.ts'
import { buildIndex, find } from '../web/src/river/find.ts'
import { everything } from '../web/src/river/layout.ts'

const scene: Scene = { id: 'park', title: 'Swing', date: '2001-06-10', place: 'Park', occasion: 'Play', characters: ['Fox'], alt: 'A fox on a swing.' }
const film = { ...scene, id: 'lake', title: 'Paddling', date: '2002-06-10', duration: 3 }
const root = 'https://example.invalid/album/'

test('each demo character has a book and search finds every appearance', () => {
  const { catalog } = collection(scenes, root)
  const names = ['Birdie', 'Kiddo', 'Mamma', 'Pip', 'Poppa']
  expect(catalog.people.map(p => p.name).sort()).toEqual(names)
  const shelf = everything(catalog.items, bound(catalog, 'person'), { w: 1200, h: 800, pad: 20 })
  expect(shelf.boxes?.map(b => b.text).sort()).toEqual(names)
  const index = buildIndex(catalog)
  for (const name of names) {
    const appearances = scenes.flatMap((s, i) => s.characters.includes(name) ? [i] : [])
    expect(find(index, name)).toEqual(new Set(appearances))
  }
})

test('only listed fictional assets can enter a build', () => {
  expect(assets([scene, film])).toEqual(['park.jpg', 'lake.jpg', 'lake.mp4'])
  expect(() => assets([scene, scene])).toThrow()
  expect(() => assets([{ ...scene, id: '../other' }])).toThrow()
})

test('the viewer can browse and search a fictional album without a server', () => {
  const { catalog } = collection([scene, film], root)
  expect(bound(catalog, 'year').map((g) => g.band)).toEqual(['2001', '2002'])
  for (const way of ['person', 'place', 'tradition'] as const) expect(bound(catalog, way).flatMap((g) => g.items)).toEqual([0, 1])
  expect(find(buildIndex(catalog), 'paddling')).toEqual(new Set([1]))
  expect(catalog.items[1]).toMatchObject({ k: 's', a: 0, b: 3, quiet: 1 })
})

test('static media stays under the deployment prefix and missing entries fail closed', () => {
  const lib = collection([scene, film], root)
  useLibrary(lib)
  const [still, movie] = lib.catalog.items
  expect(mediaUrl(movie, 's')).toBe(root + 'media/lake.jpg')
  expect(videoUrl(movie)).toBe(root + 'media/lake.mp4')
  expect(sheetUrl('0')).toBe(root + 'media/sheet.jpg')
  expect(() => sheetUrl('1')).toThrow()
  expect(() => videoUrl(still)).toThrow()
  lib.media.delete(still.id)
  expect(() => mediaUrl(still, 'l')).toThrow()
})

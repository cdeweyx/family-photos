import { expect, test, vi } from 'vitest'
import { showViewer } from '../web/src/static/viewer.tsx'

vi.mock('../web/src/static/viewer.tsx', () => ({ showViewer: vi.fn() }))

test('the shelf opens while the films load and a failed clip keeps its file URL', async () => {
  let fail!: () => void
  const clip = new Promise<Response>((_, reject) => { fail = () => reject(new Error('Offline')) })
  vi.stubGlobal('document', { baseURI: 'http://127.0.0.1/demo/' })
  vi.stubGlobal('fetch', () => clip)
  try {
    await import('../demo/main.ts')
    expect(showViewer).toHaveBeenCalledOnce()
    const [library] = vi.mocked(showViewer).mock.calls[0]
    const movie = [...library.media.values()].find(media => media.video)!
    expect(movie.video).toBeInstanceOf(Promise)
    fail()
    await expect(movie.video).resolves.toMatch(/^http:\/\/127\.0\.0\.1\/demo\/media\/\w+\.mp4$/)
  } finally {
    vi.unstubAllGlobals()
  }
})

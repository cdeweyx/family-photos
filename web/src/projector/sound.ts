/** The machine itself: a slide dropping, and film running. Made here, played softly, and only once sound is on. */
export class Machine {
  private ctx: AudioContext | null = null
  private noise: AudioBuffer | null = null
  private last = 0
  private next = 0
  on(yes: boolean) {
    if (yes && !this.ctx) {
      this.ctx = new AudioContext()
      const b = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.25, this.ctx.sampleRate)
      const d = b.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      this.noise = b
    }
    if (yes) void this.ctx!.resume()
    else void this.ctx?.suspend()
  }
  private hit(at: number, freq: number, q: number, level: number, len: number) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.noise
    f.type = 'bandpass'
    f.frequency.value = freq
    f.Q.value = q
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(level, at + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, at + len)
    s.connect(f).connect(g).connect(c.destination)
    s.start(at, Math.random() * 0.1, len + 0.02)
  }
  /** One slide falls into place. */
  drop() {
    const c = this.ctx
    if (!c || c.state !== 'running' || c.currentTime - this.last < 0.07) return
    const t = (this.last = c.currentTime)
    this.hit(t, 2100, 2.5, 0.05, 0.028)
    this.hit(t + 0.012, 190, 1.4, 0.22, 0.09)
    this.hit(t + 0.05, 1300, 3, 0.022, 0.03)
  }
  /** Film going through, one tick per frame shown. */
  run(rate: number, amount: number) {
    const c = this.ctx
    if (!c || c.state !== 'running' || amount < 0.05) return
    const t = c.currentTime
    if (this.next < t) this.next = t
    while (this.next < t + 0.05) {
      this.hit(this.next, 1500 + Math.random() * 400, 3, 0.02 * amount, 0.018)
      this.next += 1 / Math.max(8, rate * 2)
    }
  }
}

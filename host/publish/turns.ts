// One heavy job at a time on this Mac, whoever's it is. A file called "pause" is the turn: whoever makes it first has it, with their name inside, and deletes it when done.
// "resting" is there whenever nothing is being made here, so whoever has the turn knows when they can start.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { cpus, loadavg } from 'node:os'
import { join } from 'node:path'

export const NAME = 'conversion'
const LONG = 20 * 60_000, LEAVE = 6 * 60_000, AGAIN = 5 * 60_000
/** Why the Mac can't take more work right now, if it can't. */
function trouble(): string {
  if (Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' })) > 1) return 'the Mac is short on memory'
  return loadavg()[0] / cpus().length > 1.5 ? 'the Mac is busy' : ''
}
/** `free` is how much room the disk that holds `dir` has, in bytes. */
export interface Mac { now(): number; sleep(ms: number): Promise<unknown>; trouble(): string; free(dir: string): number }
const mac: Mac = { now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), trouble, free: (dir) => { const { bavail, bsize } = statfsSync(dir); return bavail * bsize } }

export class Turns {
  private dir: string
  private say: (s: string) => void
  private takes: boolean
  private mac: Mac
  /** When this took the turn, or 0. */
  private since = 0
  private ended = 0
  /** Someone else has had a turn since this one's last. */
  private other = true
  private told = ''
  private checkAt = 0
  /** `takes` is for the long conversion, which takes turns like anyone else. Without it, this only waits for whoever has one. */
  constructor(dir: string, say: (s: string) => void, takes = false, on: Mac = mac) {
    this.dir = dir; this.say = say; this.takes = takes; this.mac = on
    // Left behind by a conversion that was stopped. There's only ever one.
    if (takes && this.owner() === NAME) rmSync(this.file('pause'), { force: true })
  }
  private file(f: string) { return join(this.dir, f) }
  private owner(): string | null { try { return readFileSync(this.file('pause'), 'utf8').trim() || 'someone' } catch { return null } }
  private rest(why: string) { if (why !== this.told || !existsSync(this.file('resting'))) { writeFileSync(this.file('resting'), why); this.say(`Waiting: ${why} (${new Date().toLocaleTimeString()})`); this.told = why } }

  /** Comes back when it's all right to make the next film or large picture. It stops for good when the disk is nearly full: what's made is kept. */
  async ready(): Promise<void> {
    // The long conversion keeps well clear of a full disk. A publish that has a film or two to make only needs a little.
    const least = this.takes ? 30 : 5
    if (this.mac.free(this.dir) < least * 1e9) { this.done(); throw new Error(`Less than ${least} GB is free on this Mac, so it stopped. Run it again when there is room, and it carries on.`) }
    if (this.since) {
      const why = this.mac.trouble()
      if (!why && this.mac.now() - this.since < LONG) return
      if (why) this.checkAt = this.mac.now() + AGAIN
      this.done(why || 'leaving the turn to someone else')
    }
    for (; ; await this.mac.sleep(1_000)) {
      const who = this.owner(), now = this.mac.now()
      // The turn this very run was started in isn't a reason to wait.
      if (who && who !== process.env.FAMILY_TURN) { this.other = true; this.rest(`${who} has the turn`); continue }
      // After its own turn, one waiting chat goes first. Some of them look again only every few minutes while the Mac is busy, so it leaves them time. If nobody comes, it carries on.
      if (this.takes && !this.other && now - this.ended < LEAVE) continue
      if (now < this.checkAt) continue
      const why = this.mac.trouble()
      if (why) { this.checkAt = now + AGAIN; this.rest(why); continue }
      if (this.takes) {
        try { writeFileSync(this.file('pause'), NAME, { flag: 'wx' }) } catch { continue }
        this.since = now
        this.say(`Took the turn (${new Date().toLocaleTimeString()})`)
      }
      rmSync(this.file('resting'), { force: true })
      this.told = ''
      return
    }
  }
  /** Gives the turn back. "resting" comes first, so the next one never waits for it. */
  done(why = 'finished') {
    if (!this.since) return
    this.rest(why)
    if (this.owner() === NAME) rmSync(this.file('pause'), { force: true })
    this.since = 0; this.ended = this.mac.now(); this.other = false
  }
}

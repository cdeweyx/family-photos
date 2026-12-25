// Slows down anyone guessing, one address at a time. There's no lock on the whole site: a stranger could set it off and keep the family out.
import { DurableObject } from 'cloudflare:workers'

const HOUR = 3600, DAY = 86400
/** How long to wait after this many wrong tries. The first few are free. */
const WAITS = [0, 0, 0, 0, 0, 30, 60, 300, 900]
/** Once strangers everywhere have been wrong this often in an hour, each address gets fewer free tries. */
const BUSY = 100
export const waitAfter = (wrong: number, busy = false) => WAITS[Math.min(wrong + (busy && wrong > 1 ? 3 : 0), WAITS.length - 1)]

export class Guesses extends DurableObject {
  private sql = this.ctx.storage.sql
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    this.sql.exec('CREATE TABLE IF NOT EXISTS tries (who TEXT PRIMARY KEY, wrong INTEGER NOT NULL, until INTEGER NOT NULL, last INTEGER NOT NULL)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS gone (id TEXT PRIMARY KEY, until INTEGER NOT NULL)')
  }
  private row(who: string) { return this.sql.exec<{ wrong: number; until: number; last: number }>('SELECT wrong, until, last FROM tries WHERE who = ?', who).toArray()[0] }
  private put(who: string, wrong: number, until: number, now: number) { this.sql.exec('INSERT OR REPLACE INTO tries VALUES (?, ?, ?, ?)', who, wrong, until, now) }

  /** Counts a try before anyone looks at the password, so a hundred sent at once are still a hundred. Returns the seconds left to wait, or 0 to go ahead.
   *  `who` is the visitor's address, and for the newer kind also the block it's in, which gets more slack because others may share it. */
  attempt(who: string[], now: number): number {
    const left = Math.max(...who.map((w) => (this.row(w)?.until ?? 0) - now))
    if (left > 0) return left
    const hour = `hour ${Math.floor(now / HOUR)}`, all = this.row(hour)?.wrong ?? 0
    who.forEach((w, i) => {
      const was = this.row(w), wrong = (was && now - was.last < DAY ? was.wrong : 0) + 1
      this.put(w, wrong, now + waitAfter(i ? Math.floor(wrong / 10) : wrong, all >= BUSY), now)
    })
    this.put(hour, all + 1, 0, now)
    this.ctx.waitUntil(this.ctx.storage.getAlarm().then((at) => (at ? undefined : this.ctx.storage.setAlarm(Date.now() + DAY * 1000))))
    return 0
  }
  /** It was the right one. */
  right(who: string[], now: number) {
    this.sql.exec('DELETE FROM tries WHERE who = ?', who[0])
    for (const w of [...who.slice(1), `hour ${Math.floor(now / HOUR)}`]) this.sql.exec('UPDATE tries SET wrong = MAX(0, wrong - 1), until = 0 WHERE who = ?', w)
  }
  /** Signing out ends that sign-in everywhere, so a copy of its cookie is no use either. */
  signOut(id: string, until: number) { this.sql.exec('INSERT OR REPLACE INTO gone VALUES (?, ?)', id, until) }
  signedOut(): string[] { return this.sql.exec<{ id: string }>('SELECT id FROM gone').toArray().map((r) => r.id) }
  async alarm() {
    const now = Math.floor(Date.now() / 1000)
    this.sql.exec('DELETE FROM tries WHERE last < ?', now - DAY)
    this.sql.exec('DELETE FROM gone WHERE until < ?', now)
    if (this.sql.exec('SELECT 1 FROM tries UNION ALL SELECT 1 FROM gone LIMIT 1').toArray().length) await this.ctx.storage.setAlarm(Date.now() + DAY * 1000)
  }
}

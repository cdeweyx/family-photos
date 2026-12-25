// Cuts one scene out of a tape, in a form every phone can start quickly and jump around in.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const run = promisify(execFile)
/** Changing any of this makes every film again. */
export const RECIPE = 'x264 v2'
/** Old tape is mostly noise, and keeping every speck of it would cost more room than the picture. Film scans are cleaner, so they're kept closer. */
const how = (combed: boolean) => (combed ? { clean: 'bwdif=mode=send_frame,hqdn3d=2:1.5:6:4.5', crf: '27', sound: '96k' } : { clean: 'hqdn3d=1.5:1.2:4:3', crf: '24', sound: '96k' })

export async function cut(tape: string, from: number, to: number, out: string, combed: boolean): Promise<void> {
  // Last in line for the processor, so the Mac stays usable while hours of tape go through it.
  await run('nice', ['-n', '19', 'ffmpeg', '-v', 'error', '-nostdin', '-y', '-ss', String(from), '-i', tape, '-t', (to - from).toFixed(3),
    '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-dn', '-sn',
    // Old tape weaves two moments into each frame. Taking them apart here looks better than doing it in the page, and packs smaller.
    '-vf', `${how(combed).clean},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', how(combed).crf, '-profile:v', 'high', '-threads', '4', '-force_key_frames', 'expr:gte(t,n_forced*2)', '-maxrate', '3M', '-bufsize', '6M',
    '-c:a', 'aac', '-b:a', how(combed).sound, '-ac', '2',
    '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', out], { maxBuffer: 1 << 24 })
}
/** How long the picture runs in a finished film. */
export async function lasts(file: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file])
  const s = Number(stdout.trim())
  if (!(s > 0.5)) throw new Error('A film came out empty.')
  return s
}

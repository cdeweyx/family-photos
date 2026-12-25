// Cuts one scene out of a tape, in a form every phone can start quickly and jump around in.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const run = promisify(execFile)
/** Changing any of this makes every film again. */
export const RECIPE = 'x264 24 v1'

export async function cut(tape: string, from: number, to: number, out: string, combed: boolean): Promise<void> {
  // Last in line for the processor, so the Mac stays usable while hours of tape go through it.
  await run('nice', ['-n', '19', 'ffmpeg', '-v', 'error', '-nostdin', '-y', '-ss', String(from), '-i', tape, '-t', (to - from).toFixed(3),
    '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-dn', '-sn',
    // Old tape weaves two moments into each frame. Taking them apart here looks better than doing it in the page, and packs smaller.
    '-vf', `${combed ? 'bwdif=mode=send_frame,' : ''}hqdn3d=1.5:1.2:4:3,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-profile:v', 'high', '-threads', '4', '-force_key_frames', 'expr:gte(t,n_forced*2)', '-maxrate', '3M', '-bufsize', '6M',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-movflags', '+faststart', '-f', 'mp4', out], { maxBuffer: 1 << 24 })
}
/** How long the picture runs in a finished film. */
export async function lasts(file: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file])
  const s = Number(stdout.trim())
  if (!(s > 0.5)) throw new Error('A film came out empty.')
  return s
}

import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run } from '../../src/main/ffmpeg.js';
/** Small real files made with the engine itself, so the same tests run on every system. */
export async function sample(dir, name, args, seconds = 12) {
  const file = path.join(dir, name);
  await run(['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=320x180:r=25:d=${seconds}`, '-f', 'lavfi', '-i', `aevalsrc='if(lt(mod(t,1),0.06),sin(2*PI*1000*t),0)':s=48000:d=${seconds}`, ...args, file]);
  return file;
}
export const H264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '100', '-pix_fmt', 'yuv420p'];
export const temp = () => mkdtemp(path.join(os.tmpdir(), 'vespereel-test-'));

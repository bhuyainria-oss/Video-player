import { open } from 'node:fs/promises';
/**
 * The hash OpenSubtitles uses: file size plus the first and last 64 KB.
 * It is also how watch progress follows a film that is renamed or on another computer.
 */
export async function fingerprint(file) {
  const fh = await open(file, 'r');
  try {
    const { size } = await fh.stat(); const chunk = 65536;
    let sum = BigInt(size);
    const add = (buf, n) => { for (let i = 0; i + 8 <= n; i += 8) sum = (sum + buf.readBigUInt64LE(i)) & 0xffffffffffffffffn; };
    const buf = Buffer.alloc(chunk);
    add(buf, (await fh.read(buf, 0, chunk, 0)).bytesRead);
    const tail = Buffer.alloc(chunk);
    add(tail, (await fh.read(tail, 0, chunk, Math.max(0, size - chunk))).bytesRead);
    return sum.toString(16).padStart(16, '0');
  } finally { await fh.close(); }
}

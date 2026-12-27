// Writes a tiny Blu-ray style (PGS) subtitle: one solid white box, shown from `from` to `to` seconds.
export function pgs({ from, to, width = 320, height = 180, x = 130, y = 130, w = 60, h = 30 }) {
  const u = (n, l) => { const b = Buffer.alloc(l); b.writeUIntBE(n, 0, l); return b; }; const seg = (t, type, data) => Buffer.concat([Buffer.from('PG'), u(Math.round(t * 90000), 4), u(0, 4), u(type, 1), u(data.length, 2), data]);
  const line = Buffer.concat([Buffer.from([0, 0x80 | w, 1]), Buffer.from([0, 0])]); const rle = Buffer.concat(Array(h).fill(line)); const win = Buffer.concat([u(1, 1), u(0, 1), u(x, 2), u(y, 2), u(w, 2), u(h, 2)]);
  const pcs = (n, state, objs) => Buffer.concat([u(width, 2), u(height, 2), u(0x10, 1), u(n, 2), u(state, 1), u(0, 1), u(0, 1), u(objs, 1), ...(objs ? [u(0, 2), u(0, 1), u(0, 1), u(x, 2), u(y, 2)] : [])]);
  return Buffer.concat([seg(from, 0x16, pcs(0, 0x80, 1)), seg(from, 0x17, win), seg(from, 0x14, Buffer.from([0, 0, 1, 235, 128, 128, 255])), seg(from, 0x15, Buffer.concat([u(0, 2), u(0, 1), u(0xc0, 1), u(rle.length + 4, 3), u(w, 2), u(h, 2), rle])), seg(from, 0x80, Buffer.alloc(0)), seg(to, 0x16, pcs(1, 0, 0)), seg(to, 0x17, win), seg(to, 0x80, Buffer.alloc(0))]);
}

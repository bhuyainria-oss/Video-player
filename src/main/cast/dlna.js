import dgram from 'node:dgram';
import os from 'node:os';

const AV = 'urn:schemas-upnp-org:service:AVTransport:1';
const RC = 'urn:schemas-upnp-org:service:RenderingControl:1';
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const pick = (s, tag) => { const m = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'i').exec(s); return m ? unxml(m[1].trim()) : null; };
export const hms = (t) => [t / 3600, (t / 60) % 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
export const unhms = (s) => { const p = String(s ?? '').split(':').map(Number); return p.length === 3 && p.every(Number.isFinite) ? p[0] * 3600 + p[1] * 60 + p[2] : 0; };

export function describe(body, location) {
  const services = [...body.matchAll(/<service>([\s\S]*?)<\/service>/gi)].map((m) => ({ type: pick(m[1], 'serviceType'), url: pick(m[1], 'controlURL') }));
  const find = (t) => { const s = services.find((x) => x.type?.startsWith(t.slice(0, -1))); return s?.url ? new URL(s.url, pick(body, 'URLBase') || location).href : null; };
  const av = find(AV); if (!av) return null;
  return { id: pick(body, 'UDN') ?? location, name: pick(body, 'friendlyName') ?? 'TV', model: pick(body, 'modelName') ?? '', kind: 'dlna', av, rc: find(RC) };
}
/** Ask every network adapter for TVs that can play media. */
export async function discover(onDevice, { wait = 3500, port = 1900, address = '239.255.255.250' } = {}) {
  const seen = new Set(); const sockets = [];
  const msg = Buffer.from(['M-SEARCH * HTTP/1.1', `HOST: ${address}:${port}`, 'MAN: "ssdp:discover"', 'MX: 2', 'ST: urn:schemas-upnp-org:device:MediaRenderer:1', '', ''].join('\r\n'));
  const hosts = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && (!i.internal || address === '127.0.0.1')).map((i) => i.address);
  for (const host of new Set(hosts)) {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true }); sockets.push(s);
    s.on('error', () => {});
    s.on('message', async (m) => {
      const loc = /^location:\s*(\S+)/im.exec(m.toString())?.[1];
      if (!loc || seen.has(loc)) return; seen.add(loc);
      try { const r = await fetch(loc, { signal: AbortSignal.timeout(4000) }); const d = describe(await r.text(), loc); if (d) onDevice(d); } catch { /* switched off meanwhile */ }
    });
    s.bind(0, host, () => { try { s.send(msg, port, address); setTimeout(() => { try { s.send(msg, port, address); } catch { /* closed */ } }, 700); } catch { /* adapter without a network */ } });
  }
  await new Promise((r) => setTimeout(r, wait));
  for (const s of sockets) try { s.close(); } catch { /* already closed */ }
}
export async function soap(url, service, action, args = {}) {
  const body = `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${service}"><InstanceID>0</InstanceID>${Object.entries(args).map(([k, v]) => `<${k}>${xml(v)}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`;
  const r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${service}#${action}"` }, signal: AbortSignal.timeout(8000) });
  const text = await r.text();
  if (!r.ok) throw new Error(pick(text, 'errorDescription') ?? `The TV refused (${r.status}).`);
  return text;
}
export class DlnaSession {
  constructor(device) { this.device = device; }
  av(action, args) { return soap(this.device.av, AV, action, args); }
  async load({ url, title, mime, seekable }) {
    const flags = `DLNA.ORG_OP=${seekable ? '01' : '00'};DLNA.ORG_CI=${seekable ? 0 : 1};DLNA.ORG_FLAGS=01700000000000000000000000000000`;
    const kind = mime.startsWith('audio') ? 'object.item.audioItem.musicTrack' : 'object.item.videoItem.movie';
    const didl = `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>${xml(title)}</dc:title><upnp:class>${kind}</upnp:class><res protocolInfo="http-get:*:${mime}:${flags}">${xml(url)}</res></item></DIDL-Lite>`;
    await this.av('Stop').catch(() => {});
    await this.av('SetAVTransportURI', { CurrentURI: url, CurrentURIMetaData: didl });
    await this.play();
  }
  play() { return this.av('Play', { Speed: 1 }); }
  pause() { return this.av('Pause'); }
  stop() { return this.av('Stop'); }
  seek(t) { return this.av('Seek', { Unit: 'REL_TIME', Target: hms(t) }); }
  async volume(v) { if (this.device.rc) await soap(this.device.rc, RC, 'SetVolume', { Channel: 'Master', DesiredVolume: Math.round(v * 100) }); }
  async status() {
    const [pos, info] = await Promise.all([this.av('GetPositionInfo'), this.av('GetTransportInfo')]);
    const state = pick(info, 'CurrentTransportState') ?? '';
    return { time: unhms(pick(pos, 'RelTime')), state: { PLAYING: 'playing', PAUSED_PLAYBACK: 'paused', TRANSITIONING: 'loading' }[state] ?? 'stopped' };
  }
  async close() { await this.stop().catch(() => {}); }
}

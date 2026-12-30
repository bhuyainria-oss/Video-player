// Vespereel's own way of finding the video on an ordinary web page.
// It reads what the page openly says about its video. It does not touch copy protection.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const text = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).trim();
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map((m) => [m[1].toLowerCase(), text(m[2] ?? m[3] ?? m[4] ?? '')]));
const KIND = [[/\.m3u8(\?|#|$)|mpegurl/i, 40], [/\.mpd(\?|#|$)|dash\+xml/i, 35], [/\.(mp4|m4v|webm|mov)(\?|#|$)|^video\//i, 30], [/\.(mp3|m4a|ogg|opus)(\?|#|$)|^audio\//i, 5]];
const kindScore = (url, type = '') => Math.max(0, ...KIND.map(([re, s]) => (re.test(url) || re.test(type) ? s : 0)));

/** Every playable address a page mentions, best first. */
export function findInPage(html, pageUrl) {
  const base = /<base\b[^>]*>/i.exec(html); const root = base ? new URL(attrs(base[0]).href || '.', pageUrl).href : pageUrl; const found = new Map();
  const add = (raw, score, type) => {
    if (!raw || /^(blob|data|javascript|about):/i.test(raw)) return; let url; try { url = new URL(raw, root); } catch { return; } if (!/^https?:$/.test(url.protocol)) return;
    const k = kindScore(url.href, type); if (!k) return; let s = score + k; const tall = /(\d{3,4})p\b|[x_/-](\d{3,4})\.(?:mp4|m3u8)/i.exec(url.href); if (tall) s += Math.min(12, +(tall[1] ?? tall[2]) / 180);
    if (/\b(ads?|advert|preroll|vast|trailer|teaser|preview|sample|thumb|sprite|hover)\b/i.test(url.href)) s -= 35; if (!(found.get(url.href)?.score >= s)) found.set(url.href, { url: url.href, score: s });
  };
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0])); const meta = (...names) => metas.filter((m) => names.includes((m.property ?? m.name ?? m.itemprop ?? '').toLowerCase())).map((m) => m.content);
  for (const m of [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]) { let j; try { j = JSON.parse(m[1]); } catch { continue; } const walk = (o, d = 0) => { if (!o || typeof o !== 'object' || d > 8) return; if (/VideoObject|AudioObject|Clip|Movie|Episode/.test(String(o['@type'])) && o.contentUrl) add(String(o.contentUrl), 45, o.encodingFormat); for (const v of Object.values(o)) walk(v, d + 1); }; walk(j); }
  for (const v of meta('og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream', 'contenturl')) add(v, 40);
  for (const m of html.matchAll(/<(video|audio)\b[^>]*>(?:([\s\S]*?)<\/\1>)?/gi)) { const a = attrs(m[0].slice(0, m[0].indexOf('>') + 1)); add(a.src ?? a['data-src'], 42, 'video/mp4'); for (const s of (m[2] ?? '').matchAll(/<source\b[^>]*>/gi)) { const x = attrs(s[0]); add(x.src ?? x['data-src'], 42 + (parseInt(x.res ?? x.size ?? x.label ?? 0, 10) || 0) / 200, x.type); } }
  // Many players keep the address inside a script, with its slashes escaped.
  const plain = html.replace(/\\u002[fF]/g, '/').replace(/\\u0026/g, '&').replace(/\\\//g, '/');
  for (const m of plain.matchAll(/(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:m3u8|mpd|mp4|webm)(?:\?[^\s"'<>\\()]*)?/gi)) add(text(m[0]), 10);
  const frames = [...html.matchAll(/<iframe\b[^>]*>/gi)].map((m) => attrs(m[0])).map((a) => a.src ?? a['data-src']).filter(Boolean).flatMap((s) => { try { const u = new URL(s, root); return /^https?:$/.test(u.protocol) ? [u.href] : []; } catch { return []; } });
  const title = meta('og:title', 'twitter:title')[0] ?? text(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '');
  return { title: title.replace(/\s+/g, ' ').slice(0, 200), list: [...found.values()].sort((a, b) => b.score - a.score).map((x) => x.url), frames: [...new Set(frames)] };
}
async function read(url, referer) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8', 'Accept-Language': 'en,de;q=0.7', ...(referer ? { Referer: referer } : {}) }, signal: AbortSignal.timeout(12000) });
  if (!r.ok || !/html|xml/.test(r.headers.get('content-type') ?? '')) { await r.body?.cancel(); return null; }
  const parts = []; let size = 0; for await (const c of r.body) { parts.push(c); size += c.length; if (size > 6e6) break; } return { html: Buffer.concat(parts).toString('utf8'), url: r.url };
}
/** Look at a page, then at the players embedded in it. */
export async function searchPage(url) {
  const page = await read(url).catch(() => null); if (!page) return { title: '', candidates: [], frames: [] }; const first = findInPage(page.html, page.url); const make = (u, ref) => ({ source: { path: u, headers: { 'User-Agent': UA, Referer: ref } } }); const out = first.list.map((u) => make(u, page.url));
  if (!out.length) for (const f of first.frames.slice(0, 5)) { const inner = await read(f, page.url).catch(() => null); if (inner) out.push(...findInPage(inner.html, inner.url).list.map((u) => make(u, inner.url))); if (out.length) break; }
  return { title: first.title, candidates: out.slice(0, 6), frames: first.frames };
}

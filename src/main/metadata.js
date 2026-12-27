// Artwork and details from the internet. Nothing here runs until the person turns it on.
const base = { tvmaze: process.env.VESPEREEL_TVMAZE ?? 'https://api.tvmaze.com', tmdb: process.env.VESPEREEL_TMDB ?? 'https://api.themoviedb.org/3', tmdbImg: process.env.VESPEREEL_TMDB_IMG ?? 'https://image.tmdb.org/t/p' };
const plain = (s) => (s ?? '').replace(/<[^>]*>/g, '').trim();
async function json(url, headers = {}) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return null;
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}
async function image(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok || !/^image\//.test(r.headers.get('content-type') ?? '')) return null;
  return Buffer.from(await r.arrayBuffer());
}
export async function findShow(name) {
  const s = await json(`${base.tvmaze}/singlesearch/shows?q=${encodeURIComponent(name)}&embed=episodes`);
  if (!s) return null;
  return { title: s.name, year: s.premiered ? +s.premiered.slice(0, 4) : null, summary: plain(s.summary), genres: s.genres ?? [], posterUrl: s.image?.original ?? s.image?.medium ?? null, source: 'TVmaze', url: s.url,
    episodes: Object.fromEntries((s._embedded?.episodes ?? []).map((e) => [`${e.season}x${e.number}`, { title: e.name, summary: plain(e.summary) }])) };
}
export async function findFilm(title, year, key) {
  const token = key.length > 60;
  const auth = token ? { Authorization: `Bearer ${key}` } : {};
  const q = new URLSearchParams({ query: title, ...(year ? { year } : {}), ...(token ? {} : { api_key: key }) });
  const hit = (await json(`${base.tmdb}/search/movie?${q}`, auth))?.results?.[0];
  if (!hit) return null;
  return { title: hit.title, year: hit.release_date ? +hit.release_date.slice(0, 4) : year, summary: hit.overview ?? '', posterUrl: hit.poster_path ? `${base.tmdbImg}/w500${hit.poster_path}` : null, source: 'TMDB', url: `https://www.themoviedb.org/movie/${hit.id}` };
}
/** Fill gaps in the library. Files that were looked up before are skipped. */
export async function enrich(library, { tmdbKey = '' } = {}, onProgress = () => {}) {
  const items = Object.values(library.items); const shows = library.store.data.shows; const report = { shows: 0, films: 0, missed: 0 };
  const names = [...new Set(items.filter((i) => i.kind === 'episode').map((i) => i.show))].filter((n) => !shows[n]?.checked);
  const films = tmdbKey ? items.filter((i) => i.kind === 'film' && !i.checked && i.duration > 40 * 60) : [];
  const total = names.length + films.length; let done = 0;
  for (const n of names) {
    const s = await findShow(n);
    if (s) { report.shows++; if (s.posterUrl) { const img = await image(s.posterUrl).catch(() => null); if (img) s.poster = await library.art.put(`show-${encodeURIComponent(n)}.jpg`, img); } } else report.missed++;
    shows[n] = { ...(s ?? {}), checked: Date.now() }; library.changed(); onProgress(++done, total);
  }
  for (const f of films) {
    const m = await findFilm(f.title, f.year, tmdbKey);
    if (m) {
      report.films++; Object.assign(f, { title: m.title, year: m.year, summary: m.summary, infoUrl: m.url });
      if (m.posterUrl && !f.poster) { const img = await image(m.posterUrl).catch(() => null); if (img) f.poster = await library.art.put(`poster-${f.id}.jpg`, img); }
    } else report.missed++;
    f.checked = Date.now(); library.changed(); onProgress(++done, total);
  }
  return report;
}

import path from 'node:path';

const JUNK = /\b(2160p|1080[pi]|720p|576p|480p|4k|uhd|hdr(10)?(\+|plus)?|dv|dovi|bluray|blu-ray|brrip|bdrip|web-?dl|webrip|web|hdtv|dvdrip|dvd|remux|x26[45]|h\.?26[45]|hevc|avc|av1|xvid|divx|aac|e?ac3|ddp?\+?\d|dts(-hd)?|truehd|atmos|flac|opus|10bit|8bit|proper|repack|extended|unrated|remastered|multi|dual|nf|amzn|imax)\b.*$/i;
const tidy = (s) => s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–([]+|[\s\-–)(\][]+$/g, '').trim();

export const VIDEO_EXT = new Set('mp4 m4v mkv webm mov avi wmv asf flv f4v ts m2ts mts mpg mpeg m2v vob ogv ogm 3gp 3g2 divx rm rmvb mxf dv wtv nut y4m'.split(' '));
export const AUDIO_EXT = new Set('mp3 m4a aac flac ogg oga opus wav wma aiff aif alac ape wv mka ac3 dts tta mpc'.split(' '));
export const SUB_EXT = new Set('srt ass ssa vtt sub smi sami ttml mpl2'.split(' '));
export const ext = (f) => path.extname(f).slice(1).toLowerCase();

/** Work out what a file is from its name and folder. */
export function parseName(file) {
  const base = path.basename(file, path.extname(file));
  const parents = path.dirname(file).split(/[\\/]/).filter(Boolean);
  if (AUDIO_EXT.has(ext(file))) return { kind: 'music', title: tidy(base) || base };

  let m = /^(.*?)[\s._\-[(]*\bs(\d{1,2})[\s._-]*e(\d{1,3})(?:-?e\d{1,3})?\b[\])]*(.*)$/i.exec(base)
    ?? /^(.*?)[\s._\-[(]+(\d{1,2})x(\d{2,3})\b[\])]*(.*)$/i.exec(base);
  let show, season, episode, rest;
  if (m) [, show, season, episode, rest] = m;
  else {
    const folder = /^(?:season|staffel|series|saison|temporada|s)[\s._-]*(\d{1,2})$/i.exec(parents.at(-1) ?? '');
    const lead = /^(?:.*?\b(?:episode|folge|ep?)[\s._-]*)?(\d{1,3})\b[\s._-]*(.*)$/i.exec(base);
    if (folder && lead) { season = folder[1]; episode = lead[1]; rest = lead[2]; show = ''; }
  }
  if (episode !== undefined) {
    show = tidy(show ?? '');
    if (!show) {
      const up = [...parents].reverse().find((p) => !/^(season|staffel|series|saison|temporada|s)[\s._-]*\d{1,2}$/i.test(p));
      show = tidy(up ?? 'Unknown series');
    }
    const y = /^(.*?)[\s(]+((?:19|20)\d{2})\)?$/.exec(show);
    const title = tidy(rest.replace(JUNK, ''));
    return { kind: 'episode', show: y ? tidy(y[1]) : show, year: y ? +y[2] : null, season: +season, episode: +episode, title: title || `Episode ${+episode}` };
  }
  m = /^(.+?)[\s._]*[([]?((?:19|20)\d{2})[)\]]?(?=$|[\s._\-)\]])(?!.*(?:19|20)\d{2}(?=$|[\s._\-)\]]))/.exec(base);
  if (m && tidy(m[1])) return { kind: 'film', title: tidy(m[1]), year: +m[2] };
  return { kind: 'film', title: tidy(base.replace(JUNK, '')) || base, year: null };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const naturalSort = (a, b) => collator.compare(a, b);

/** Files that belong after this one: same series if it is an episode, same numbered set otherwise. */
export function episodeQueue(file, siblings) {
  const me = parseName(file);
  const all = siblings.filter((f) => (me.kind === 'music' ? AUDIO_EXT : VIDEO_EXT).has(ext(f))).sort(naturalSort);
  if (me.kind === 'music') return all;
  if (me.kind === 'episode') {
    const same = all.map((f) => [f, parseName(f)]).filter(([, p]) => p.kind === 'episode' && p.show.toLowerCase() === me.show.toLowerCase());
    return same.sort(([a, x], [b, y]) => x.season - y.season || x.episode - y.episode || naturalSort(a, b)).map(([f]) => f);
  }
  const shape = (f) => path.basename(f, path.extname(f)).replace(/\d+/g, '#').toLowerCase();
  const mine = shape(file);
  const set = mine.includes('#') ? all.filter((f) => shape(f) === mine && parseName(f).year === me.year) : [];
  return set.length > 1 ? set : [file];
}

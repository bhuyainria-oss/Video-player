import path from 'node:path';
import { searchPage } from './page-finder.js';
import { fromYtDlp } from './web-helper.js';

const MEDIA = /\.(m3u8|mpd|mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav|ts|avi)(\?|#|$)/i;
const PROTECTED = /(^|\.)(netflix|disneyplus|primevideo|hbomax|max|hulu|paramountplus|peacocktv|wowtv|sky|joyn|crunchyroll|dazn)\.(com|de|tv|co\.uk)$|(^|\.)tv\.apple\.com$/i;
// Sites whose pages never name their video openly, so there is no point looking.
const NEEDS_HELPER = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|twitch\.tv|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|dailymotion\.com|dai\.ly|bilibili\.com|vimeo\.com|soundcloud\.com|reddit\.com)$/i;

/** From an address to things that can be played, best first. */
export async function resolveLink(input, { helper = null, height = 1080, languages = [] } = {}) {
  const url = new URL(input); if (!/^(https?|rtsp|rtmps?|srt|udp|rtp|ftp):$/.test(url.protocol)) throw new Error('This kind of address is not supported.');
  let name = url.hostname; try { name = decodeURIComponent(path.posix.basename(url.pathname)).replace(/\.\w+$/, '') || url.hostname; } catch { /* odd characters in the address */ } const plain = { candidates: [{ source: { path: url.href } }], title: name };
  if (!/^https?:$/.test(url.protocol) || MEDIA.test(url.pathname)) return plain; if (PROTECTED.test(url.hostname)) throw new Error('Videos on this site are copy protected, so they only play on the site itself or in its app.');
  const type = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) }).then((r) => r.headers.get('content-type') ?? '', () => ''); if (/^(video|audio)\/|mpegurl|dash\+xml/i.test(type)) return plain;
  let why = null; let own = null;
  if (helper && await helper.find()) { try { return fromYtDlp(await helper.read(url.href, height), { languages }); } catch (e) { why = e; } }
  if (!NEEDS_HELPER.test(url.hostname)) { own = await searchPage(url.href); if (own.candidates.length) return { candidates: own.candidates, title: own.title || name }; }
  if (why) throw new Error(friendly(why.message)); throw Object.assign(new Error('Vespereel could not find a video on this page by itself. The free helper yt-dlp knows many more sites.'), { code: 'NEEDS_HELPER' });
}
export function friendly(m) {
  if (/drm|copy protect/i.test(m)) return 'This video is copy protected, so it only plays on its own site or app.'; if (/sign in|log ?in|cookies|members[- ]only|private video|authenticat/i.test(m)) return 'This video needs you to be signed in, which Vespereel cannot do. Watch it in your browser.';
  if (/not available in your (country|location)|geo/i.test(m)) return 'This video is not available in your country.'; if (/unsupported url|no video|no media/i.test(m)) return 'No video was found on this page.'; if (/unavailable|removed|does not exist|404/i.test(m)) return 'This video is no longer available.';
  if (/unable to download|timed out|connection|resolve/i.test(m)) return 'The page could not be reached. Check your connection and the address.'; return `The page could not be played. ${m}`;
}

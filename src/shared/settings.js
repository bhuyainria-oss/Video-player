import { LOCAL, languageName } from './languages.js';
// Every setting in one place. The settings page and its search are built from this list.
const yes = { type: 'switch', default: true };
const no = { type: 'switch', default: false };
export const SECTIONS = [
  ['playback', 'Playback'], ['look', 'Look'], ['subtitles', 'Subtitles'], ['sound', 'Sound'], ['library', 'Library'], ['controls', 'Mouse and keys'], ['files', 'Files and links'], ['plugins', 'Plugins'],
];
export const ACTIONS_FOR_CLICK = [['none', 'Nothing'], ['play', 'Play or pause'], ['back', 'Skip back'], ['forward', 'Skip forward'], ['fullscreen', 'Full screen'], ['previous', 'Previous in queue'], ['next', 'Next in queue'], ['subtitles', 'Subtitles on or off'], ['mini', 'Mini player']];
export const SETTINGS = [
  { key: 'resume', section: 'playback', label: 'Continue where I stopped', help: 'Films pick up from the last moment you watched.', ...yes },
  { key: 'autoNext', section: 'playback', label: 'Play the next episode', help: 'Starts after a short countdown you can cancel.', ...yes },
  { key: 'skipStep', section: 'playback', label: 'Skip length', help: 'Used by the arrow keys and the skip buttons.', type: 'choice', default: 10, options: [[5, '5 seconds'], [10, '10 seconds'], [15, '15 seconds'], [30, '30 seconds']] },
  { key: 'hdr', section: 'playback', label: 'HDR films', help: 'Convert to SDR if HDR films look grey or washed out on your screen.', type: 'choice', default: 'auto', options: [['auto', 'Automatic'], ['sdr', 'Always convert to SDR']] },
  { key: 'deinterlace', section: 'playback', label: 'Smooth out interlaced video', help: 'Removes comb lines from old TV recordings and DVDs.', advanced: true, ...yes },
  { key: 'convertLimit', section: 'playback', label: 'Largest size when converting', help: 'Lower this if files that need converting stutter.', advanced: true, type: 'choice', default: 0, options: [[0, 'Automatic'], [2160, '2160p'], [1080, '1080p'], [720, '720p']] },

  { key: 'theme', section: 'look', label: 'Theme', type: 'choice', default: 'dusk', options: [['dusk', 'Dusk'], ['dawn', 'Dawn'], ['system', 'Follow my computer']] },
  { key: 'accent', section: 'look', label: 'Accent colour', type: 'swatch', default: 'rose', options: [['rose', 'Rose'], ['sky', 'Sky'], ['moss', 'Moss'], ['lamp', 'Lamplight']] },
  { key: 'density', section: 'look', label: 'Spacing', type: 'choice', default: 'roomy', options: [['roomy', 'Roomy'], ['compact', 'Compact']] },
  { key: 'controls', section: 'look', label: 'Playback controls', help: 'Floating controls hide while you watch. Docked controls stay under the picture.', type: 'choice', default: 'floating', options: [['floating', 'Floating'], ['docked', 'Docked']] },
  { key: 'panels', section: 'look', label: 'Side panels', help: 'Choose whether panels sit beside the picture or on top of it.', type: 'choice', default: 'beside', options: [['beside', 'Beside the picture'], ['over', 'Over the picture']] },
  { key: 'colourLine', section: 'look', label: 'Draw the timeline in the film’s colours', help: 'Each stretch of the timeline shows the colour of that part of the film, so scenes are easy to find.', ...yes },

  { key: 'subLang', section: 'subtitles', label: 'Preferred language', help: 'Two-letter codes in order, for example: en, de', type: 'text', default: 'en' },
  { key: 'subAuto', section: 'subtitles', label: 'Turn on when the sound is in another language', ...yes },
  { key: 'subOriginal', section: 'subtitles', label: 'Keep original styling', help: 'Shows styled subtitles with the fonts and positions their makers chose.', ...yes },
  { key: 'subSize', section: 'subtitles', label: 'Text size', type: 'range', default: 100, min: 50, max: 220, step: 5, unit: '%' },
  { key: 'subFont', section: 'subtitles', label: 'Font', type: 'choice', default: 'Sofia Sans', options: [['Sofia Sans', 'Sofia Sans'], ['Arial', 'Arial'], ['Georgia', 'Georgia'], ['Verdana', 'Verdana'], ['system-ui', 'System font']] },
  { key: 'subColour', section: 'subtitles', label: 'Text colour', type: 'colour', default: '#ffffff' },
  { key: 'subBack', section: 'subtitles', label: 'Background', type: 'choice', default: 'outline', options: [['outline', 'Outline'], ['box', 'Dark box'], ['none', 'None']] },
  { key: 'osKey', section: 'subtitles', label: 'OpenSubtitles key', help: 'Needed to search for subtitles. A free key comes with an account at opensubtitles.com.', type: 'secret', default: '' },
  { key: 'capModel', section: 'subtitles', label: 'Accuracy when making subtitles', help: 'Subtitles are made on this computer. The sound is never sent anywhere.', type: 'choice', default: 'base', options: [['tiny', 'Fast'], ['base', 'Balanced'], ['turbo', 'Most accurate']] },
  { key: 'capShow', section: 'subtitles', label: 'My subtitle language', help: 'Suggested whenever Vespereel makes or translates subtitles.', type: 'choice', default: '', options: [['', 'The spoken language'], ...Object.keys(LOCAL).map((c) => [c, languageName(c)]).sort((a, b) => a[1].localeCompare(b[1]))] },
  { key: 'capAuto', section: 'subtitles', label: 'Make subtitles when a film has none', help: 'Starts by itself once the listening model has been downloaded.', ...no },
  { key: 'translator', section: 'subtitles', label: 'Translate with', help: 'On this computer: 33 languages, offline and private. DeepL is an online service that needs a key and receives the subtitle text.', type: 'choice', default: 'local', options: [['local', 'This computer'], ['deepl', 'DeepL']] },
  { key: 'deeplKey', section: 'subtitles', label: 'DeepL key', help: 'Only needed when you translate with DeepL. It comes with a DeepL API account.', type: 'secret', default: '', advanced: true },

  { key: 'audioLang', section: 'sound', label: 'Preferred sound language', help: 'Two-letter code, for example: de. Leave empty to use the film’s own choice.', type: 'text', default: '' },
  { key: 'maxVolume', section: 'sound', label: 'Loudest volume', help: 'Above 100% makes quiet films louder, but can distort.', type: 'choice', default: 200, options: [[100, '100%'], [200, '200%'], [300, '300%']] },
  { key: 'pitch', section: 'sound', label: 'Keep voices natural at other speeds', ...yes },

  { key: 'online', section: 'library', label: 'Get artwork and episode names online', help: 'Sends the names of your series to TVmaze, and films to TMDB if you add a key. Nothing else is shared.', ...no },
  { key: 'tmdbKey', section: 'library', label: 'TMDB key for films', help: 'Free with an account at themoviedb.org.', type: 'secret', default: '' },
  { key: 'syncDir', section: 'library', label: 'Share progress between computers', help: 'Pick a folder both computers can reach, for example in iCloud Drive or OneDrive.', type: 'folder', default: '' },

  { key: 'clickLeft', section: 'controls', label: 'Double-click the left third', type: 'choice', default: 'back', options: ACTIONS_FOR_CLICK },
  { key: 'clickMiddle', section: 'controls', label: 'Double-click the middle', type: 'choice', default: 'fullscreen', options: ACTIONS_FOR_CLICK },
  { key: 'clickRight', section: 'controls', label: 'Double-click the right third', type: 'choice', default: 'forward', options: ACTIONS_FOR_CLICK },
  { key: 'clickOnce', section: 'controls', label: 'A single click plays or pauses', ...yes },
  { key: 'wheelY', section: 'controls', label: 'Scroll up and down', type: 'choice', default: 'volume', options: [['volume', 'Changes the volume'], ['seek', 'Moves through the film'], ['none', 'Nothing']] },
  { key: 'wheelX', section: 'controls', label: 'Swipe left and right', help: 'Two fingers on a trackpad.', type: 'choice', default: 'seek', options: [['seek', 'Moves through the film'], ['volume', 'Changes the volume'], ['none', 'Nothing']] },
  { key: 'keys', section: 'controls', label: 'Keyboard shortcuts', type: 'keys', default: {} },

  { key: 'saveDir', section: 'files', label: 'Save screenshots and clips in', type: 'folder', default: '' },
  { key: 'shotFormat', section: 'files', label: 'Screenshot format', type: 'choice', default: 'png', options: [['png', 'PNG, exact'], ['jpg', 'JPG, smaller']] },
  { key: 'webHeight', section: 'files', label: 'Largest picture for web video', type: 'choice', default: 1080, options: [[480, '480p'], [720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']] },
  { key: 'webHelper', section: 'files', label: 'Web video helper', type: 'helper', default: null },
  { key: 'ytdlp', section: 'files', label: 'Use my own yt-dlp', help: 'Only needed if you installed yt-dlp in an unusual place.', advanced: true, type: 'text', default: '' },
  { key: 'pluginsPage', section: 'plugins', label: 'Plugins', type: 'plugins', default: null },
];
export const DEFAULTS = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
/** Only accept values the settings page could have produced. */
export function clean(key, value) {
  const s = SETTINGS.find((x) => x.key === key); if (!s) return undefined;
  switch (s.type) {
    case 'switch': return !!value;
    case 'choice': case 'swatch': return s.options.some(([v]) => v === value) ? value : s.default;
    case 'range': return Math.min(s.max, Math.max(s.min, Number(value) || s.default));
    case 'colour': return /^#[0-9a-f]{6}$/i.test(value) ? value : s.default;
    case 'keys': return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([k, v]) => typeof k === 'string' && typeof v === 'string').slice(0, 200)) : {};
    default: return typeof value === 'string' ? value.trim().slice(0, 1000) : s.default;
  }
}

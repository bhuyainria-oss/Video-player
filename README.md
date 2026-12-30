# Vespereel

A video player for Mac and Windows. Its timeline is drawn in the film's own colours, so you can see the night scene or the desert before you jump to it.

![Vespereel playing a film, with the timeline drawn in the colours of each scene](docs/images/player.jpg)

The name joins *vesper*, evening, and *reel*.

## What it does

**Plays what you have.** Common files play directly on your graphics card. Anything else (AVI, WMV, MPEG-2, DTS or AC3 sound, 10-bit video, Blu-ray subtitles) goes through the bundled FFmpeg engine while you watch. You never install codecs.

**Library.** Add a folder and it sorts films, series and music, remembers where you stopped, and queues the next episode. Posters and episode names can be fetched online if you turn that on.

![The library](docs/images/home.jpg)

**Subtitles.** Up to three at once, each with its own place and timing. Original styling is kept. You can search what was said, click a line to go there, have lines read aloud, and find subtitles through OpenSubtitles.

**Subtitles from sound, in your language.** When a film has none, Vespereel listens and writes them. Japanese, Korean and Chinese have a listening model of their own. It then translates between 33 languages in any direction, with both languages on screen if you like, and does the same for subtitles a film already has. All of this runs on your computer and works offline after one download. DeepL can be used instead, with your own key.

**Web video.** Paste a link. Vespereel finds the video on many pages by itself. For the rest it can download the free helper [yt-dlp](https://github.com/yt-dlp/yt-dlp), check it, and keep it up to date.

**Sound and picture.** Ten-band equaliser, night mode, volume up to 300%, sound timing in both directions, colour and sharpness controls, automatic black bar removal, zoom, turn and mirror, HDR to SDR conversion.

**On a TV.** Sends films to Chromecast and DLNA TVs, converting them when the TV needs it.

**Tools.** Screenshots, clips, GIFs, converting, contact sheets, screen recording, bookmarks, repeat a part, playlists, mini player.

**Yours to arrange.** Two side panels, floating or docked controls, four accent colours, light and dark themes, every shortcut changeable, and plugins you install from inside the app.

![Side panels with a transcript and subtitle settings](docs/images/panels.jpg)

## Install

Open the [latest build](https://github.com/bhuyainria-oss/Video-player/actions/workflows/build.yml), choose the newest run with a green tick, and download the file for your computer under *Artifacts*. You need to be signed in to GitHub. The Mac version needs Apple silicon (M1 or later) and macOS 13 or newer; translating needs macOS 14.

The Windows version is tested automatically on Windows. The Mac version uses the same code, but its checks have not run on a real Mac yet.

The app is not signed with a paid developer certificate, so both systems warn you the first time:

- **Mac:** move the app to Applications and open it once. Then go to System Settings, Privacy and Security, and choose *Open Anyway*.
- **Windows:** choose *More info*, then *Run anyway*.

## Known limits

- AirPlay and Roku are not supported. Use DLNA or Chromecast, or mirror your screen.
- Blu-ray and DVD discs with copy protection do not play, and disc menus are not shown.
- Dolby Vision without an HDR10 base shows wrong colours when it has to be converted. Dolby and DTS sound is decoded, not passed through to a receiver.
- 4K video that has to be converted needs a graphics card with a video encoder. Without one it is reduced to 1080p.
- Subtitles made from sound contain mistakes, above all in names, songs and fast speech. "Most accurate" needs about 2 GB of free memory, translating about 1 GB.
- Copy-protected services such as Netflix, and videos that need you to be signed in, do not play.
- Casting was tested against simulated TVs, not yet against real ones.
- When a website drops the connection, Vespereel reconnects and carries on at the same second. After several failed tries it says so.
- Websites change often. When one stops working, an update of yt-dlp usually repairs it. Some sites do not allow watching outside their own site; check their terms.

## Privacy

Vespereel has no accounts, tracking or adverts, and goes online only when you use something that needs it: opening a link, online artwork, subtitle search, DeepL, the plugin list, or the one-time downloads for subtitles and web video. Sound is never sent anywhere. DeepL receives subtitle text, and only if you add a key. Service keys are stored encrypted by your system where it supports that.

## Shortcuts

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Space | Play or pause | S | Subtitles |
| ← → | Skip | Z X | Subtitles earlier, later |
| Shift ← → | Skip a minute | R | Repeat the last line |
| ↑ ↓ | Volume | L | Repeat a part |
| , . | One frame | C | Screenshot |
| [ ] | Speed | D | Bookmark |
| F | Full screen | P | Mini player |
| Q E | Side panels | Ctrl or ⌘ K | Search everything |

## Run it from the source

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm ci
npm run setup      # downloads the engine and checks it
npm start
npm test           # engine, library, casting, plugins
npm run test:app   # drives the real app with real files
npm run dist       # makes an installer
```

| Folder | Contents |
| --- | --- |
| `src/main` | Library, engine, casting, captions, files |
| `src/renderer` | Everything you see |
| `src/shared/settings.js` | Every setting in one list |
| `plugins` | Bundled plugins and the online catalogue. See [writing a plugin](docs/plugins.md). |

No licence has been chosen for this code yet. Parts made by others are listed in [THIRD-PARTY.md](THIRD-PARTY.md).

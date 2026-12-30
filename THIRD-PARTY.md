# Other people's work in Vespereel

| Part | Used for | Licence |
| --- | --- | --- |
| [FFmpeg](https://ffmpeg.org) | Reading and converting media. Runs as a separate program. Builds from [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static), release b6.1.1, which lists the source of each build. | GPL-3.0-or-later |
| [Electron](https://www.electronjs.org) | App shell and built-in video decoding | MIT, with Chromium and FFmpeg notices included in the app |
| [JASSUB](https://github.com/ThaUnknown/jassub) and libass | Drawing styled subtitles | LGPL-2.1-or-later AND others, see `node_modules/jassub/dist/COPYRIGHT` |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Live captions | Apache-2.0 |
| [Whisper](https://github.com/openai/whisper) and [Silero VAD](https://github.com/snakers4/silero-vad) models | Live captions. Downloaded only when you start captions for the first time. | MIT |
| [VoxNexus-MT 0.6B](https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B) | Translating subtitles on your computer. Downloaded when first used. | VoxNexus MT Community License 1.0 and Gemma Terms of Use. Free for personal, non-commercial use. A business must register with VoxNexus first and show “Powered by VoxNexus”. |
| [SenseVoice Small](https://github.com/FunAudioLLM/SenseVoice) by FunAudioLLM | Listening to Japanese, Korean and Chinese. Downloaded when first used. | FunASR Model License |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Runs the translator | MIT |
| [@huggingface/tokenizers](https://github.com/huggingface/tokenizers.js) | Prepares text for the translator | Apache-2.0 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Finding videos on websites. A separate program, downloaded from its project when you agree. | Unlicense, its packaged versions also contain GPL-3.0-or-later parts |
| [bonjour-service](https://github.com/onlxltd/bonjour-service) | Finding Chromecasts | MIT |
| [chardet](https://github.com/runk/node-chardet) | Reading old subtitle files | MIT |
| [Sofia Sans](https://github.com/lettersoup/Sofia-Sans) | Typeface | OFL-1.1 |

Artwork and details come from [TVmaze](https://www.tvmaze.com) (CC BY-SA) and [TMDB](https://www.themoviedb.org) when you turn them on. This product uses the TMDB API but is not endorsed or certified by TMDB. Subtitle search uses [OpenSubtitles](https://www.opensubtitles.com).

## Android app

The code in `android/` is under the [GNU General Public License, version 3](android/LICENSE), because it is built on parts with that licence. The Android app also uses the listening and translating models, ONNX Runtime and Sofia Sans from the list above.

| What | Used for | Licence |
| --- | --- | --- |
| [libmpv for Android](https://github.com/jarnedemeulemeester/libmpv-android) with mpv and FFmpeg | Playing films | GPL-3.0-or-later |
| [youtubedl-android](https://github.com/yausername/youtubedl-android) with Python and QuickJS | Running yt-dlp | GPL-3.0 |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | Recognising speech | Apache-2.0 |
| [Apache Commons Compress](https://commons.apache.org/proper/commons-compress/) | Unpacking the models | Apache-2.0 |
| [AndroidX and Jetpack Compose](https://developer.android.com/jetpack/androidx) | Interface | Apache-2.0 |

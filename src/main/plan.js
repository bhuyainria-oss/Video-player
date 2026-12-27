// Decides how a file is played, and writes the engine command for it.
//   direct     the app decodes the file itself, with the graphics card where possible
//   remux      picture is copied untouched, only the wrapper and sound change
//   transcode  picture is converted while you watch

const DIRECT_CONTAINERS = ['mov', 'mp4', 'matroska', 'webm', 'mp3', 'flac', 'ogg', 'wav'];
const DIRECT_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac']);
const COPY_AUDIO = new Set(['aac', 'opus', 'flac']);

export function videoSupported(video, player = {}) {
  if (!video) return true;
  const tenBit = /10|12|p010/.test(video.pixFmt);
  const chroma420 = /^(yuvj?420p|p010|nv12)/.test(video.pixFmt);
  switch (video.codec) {
    case 'h264': return !tenBit && chroma420;
    case 'hevc': return !!player.hevc && chroma420 && (!tenBit || !!player.hevc10);
    case 'vp8': return !tenBit;
    case 'vp9': return chroma420;
    case 'av1': return chroma420 && player.av1 !== false;
    default: return false;
  }
}

export function decide(info, opts = {}, player = {}) {
  const audio = info.audio[opts.audio ?? 0];
  const remote = !!opts.remote;
  const container = info.format.split(',').some((f) => DIRECT_CONTAINERS.includes(f));
  const convert = [];
  if (info.video) {
    if (!videoSupported(info.video, player)) convert.push(`${info.video.codec.toUpperCase()} picture`);
    if (opts.burn != null) convert.push('picture-based subtitles');
    if (info.video.interlaced && opts.deinterlace !== false) convert.push('interlaced picture');
    if (info.video.hdr && opts.sdr) convert.push('HDR to SDR');
    if (opts.maxHeight && info.video.height > opts.maxHeight) convert.push(`limit to ${opts.maxHeight}p`);
  }
  if (convert.length || opts.force === 'transcode') return { mode: 'transcode', why: convert.join(', ') || 'compatibility' };
  const repack = [];
  if (!container) repack.push('file type');
  if (audio && !DIRECT_AUDIO.has(audio.codec) && !(audio.codec.startsWith('pcm_') && info.format === 'wav')) repack.push(`${audio.codec.toUpperCase()} sound`);
  if ((opts.audio ?? 0) !== 0) repack.push('second audio track');
  if (opts.audioDelay < 0) repack.push('earlier sound');
  if (opts.extraAudio) repack.push('separate sound file');
  if (remote) repack.push('network stream');
  if (repack.length || opts.force === 'remux') return { mode: 'remux', why: repack.join(', ') || 'compatibility' };
  return { mode: 'direct', why: '' };
}

const TONEMAP = (peak) => `zscale=t=linear:npl=${peak},format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv`;

export function videoFilters(info, opts, caps) {
  const f = [];
  const v = info.video;
  if (v.interlaced && opts.deinterlace !== false) f.push('bwdif=mode=send_frame');
  if (opts.maxHeight && v.height > opts.maxHeight) f.push(`scale=-2:${opts.maxHeight}`);
  if (v.hdr && caps.tonemap) f.push(TONEMAP(100));
  if (opts.burnFile) f.push(`subtitles=filename='${escapeFilterPath(opts.burnFile)}'`);
  f.push('scale=trunc(iw/2)*2:trunc(ih/2)*2', 'format=yuv420p');
  return f.join(',');
}
/** FFmpeg filter strings need two rounds of escaping around paths. */
export const escapeFilterPath = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\\\\\''");

export function encoderArgs(encoder, height = 1080) {
  const mbps = height > 1500 ? 40 : height > 800 ? 16 : 8;
  switch (encoder) {
    case 'h264_videotoolbox': return ['-c:v', encoder, '-b:v', `${mbps}M`, '-realtime', '1', '-allow_sw', '1'];
    case 'h264_nvenc': return ['-c:v', encoder, '-preset', 'p4', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-maxrate', `${mbps * 2}M`, '-bufsize', `${mbps * 4}M`];
    case 'h264_qsv': return ['-c:v', encoder, '-preset', 'faster', '-global_quality', '20'];
    case 'h264_amf': return ['-c:v', encoder, '-quality', 'speed', '-rc', 'cqp', '-qp_i', '20', '-qp_p', '22'];
    default: return ['-c:v', 'libx264', '-preset', 'superfast', '-crf', '19', '-tune', 'fastdecode'];
  }
}

const secs = (t) => Math.max(0, t).toFixed(6);

/**
 * Engine arguments that produce fragmented MP4 on stdout.
 *
 * For the app's own player every chunk keeps the film's real timestamps, so a
 * seek lands exactly where it was asked to and sound cannot drift from picture.
 * With zeroBased (used for TVs) the stream starts at zero instead.
 * inputFor(source) supplies the "-i" part, which keeps this file free of side effects.
 */
export function streamArgs({ source, info, plan, start = 0, opts = {}, caps = { encoder: 'libx264', tonemap: true }, inputFor }) {
  const a = info.audio[opts.audio ?? 0];
  const copyVideo = plan.mode === 'remux';
  const zero = !!opts.zeroBased;
  const out = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  if (!zero || opts.burnFile) out.push('-copyts', '-start_at_zero');
  // A picture-based subtitle that is already on screen was sent earlier in the file, so reading starts a little before.
  const lead = opts.burn != null && start > 0 ? Math.min(start, 8) : 0;
  const seek = start > 0 ? ['-ss', secs(start - lead)] : [];
  if (zero && copyVideo && start > 0) seek.unshift('-noaccurate_seek');
  if (plan.mode === 'transcode' && info.video) out.push('-hwaccel', 'auto');
  out.push(...seek, ...inputFor(source));
  let audioInput = 0;
  if (opts.extraAudio) { out.push(...seek, ...inputFor(opts.extraAudio)); audioInput = 1; }
  else if (opts.audioDelay < 0 && a) {
    out.push('-itsoffset', opts.audioDelay.toFixed(3), ...seek, ...inputFor(source)); audioInput = 1;
  }
  if (info.video) {
    if (copyVideo) {
      out.push('-map', `0:${info.video.index}`, '-c:v', 'copy');
      if (info.video.codec === 'hevc') out.push('-tag:v', 'hvc1');
    } else {
      const filters = videoFilters(info, opts, caps);
      if (opts.burn != null) out.push('-filter_complex', `[0:${info.video.index}][0:s:${opts.burn}]overlay=eof_action=pass${lead ? `,trim=start=${secs(start)}` : ''},${filters}[v]`, '-map', '[v]');
      else out.push('-map', `0:${info.video.index}`, '-vf', filters);
      const h = Math.min(opts.maxHeight ?? 1e9, info.video.height);
      out.push(...encoderArgs(caps.encoder, h), '-g', String(Math.round((info.video.fps ?? 25) * 2)));
    }
  }
  if (a || opts.extraAudio) {
    out.push('-map', opts.extraAudio ? '1:a:0' : `${audioInput}:${a.index}`);
    if (lead) out.push('-af', `atrim=start=${secs(start)}`);
    if (copyVideo && a && !opts.extraAudio && COPY_AUDIO.has(a.codec) && !opts.stereo) out.push('-c:a', 'copy');
    else out.push('-c:a', 'aac', '-b:a', (a?.channels ?? 2) > 2 && !opts.stereo ? '448k' : '224k', '-ac', String(opts.stereo ? 2 : Math.min(6, a?.channels ?? 2)), '-ar', '48000');
  }
  if (zero && opts.burnFile && start > 0) out.push('-output_ts_offset', `-${secs(start)}`);
  out.push('-sn', '-dn', '-map_chapters', '-1', '-map_metadata', '-1', '-max_muxing_queue_size', '2048', '-strict', '-2');
  if (!zero) out.push('-avoid_negative_ts', 'disabled', '-use_editlist', '0');
  out.push('-movflags', `frag_keyframe+empty_moov+default_base_moof${zero ? '' : '+frag_discont'}`, '-frag_duration', '500000', '-f', 'mp4', 'pipe:1');
  return out;
}

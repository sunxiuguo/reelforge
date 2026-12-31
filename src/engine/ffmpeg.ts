import { ASPECT_RATIO_PROFILES, computeSafeCaptionLayout, estimateTextWidthPx } from './ratios.ts';
import type { AspectRatioKey, EncoderMode, ReelForgeSpec, SceneSpec } from './schema.ts';
import { isValidHexColor } from './schema.ts';

export interface SceneRenderInput {
  sceneId: string;
  imagePath: string;
}

export interface FfmpegRenderOptions {
  ratio: AspectRatioKey;
  encoder: EncoderMode;
  fontPath: string;
  outputPath: string;
  audioPath?: string;
  scaleFactor?: number;
}

export interface FfmpegRenderPlan {
  executable: 'ffmpeg';
  args: string[];
  filterComplex: string;
  width: number;
  height: number;
  fps: number;
  encoder: EncoderMode;
}

const SAFE_FILTER_PATH_RE = /^[A-Za-z0-9_./-]+$/;
const SAFE_FS_PATH_RE = /^[A-Za-z0-9_ ./-]+$/;

/**
 * Validates that a filesystem path passed to FFmpeg argv or filtergraph options
 * contains no control characters, option-prefix injection, protocol URI prefix,
 * or parent traversal.
 */
export function assertSafeFfmpegPath(filePath: string, allowSpaces = false): string {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new Error('FFmpeg path cannot be empty');
  }
  if (/[\u0000-\u001f\u007f]/.test(filePath)) {
    throw new Error('FFmpeg path contains control characters');
  }
  if (filePath.startsWith('-')) {
    throw new Error('FFmpeg path cannot start with "-" (option injection blocked)');
  }
  if (filePath.includes('..')) {
    throw new Error('FFmpeg path cannot contain parent directory traversal ("..")');
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(filePath)) {
    throw new Error('FFmpeg path cannot specify a protocol URI scheme');
  }
  const re = allowSpaces ? SAFE_FS_PATH_RE : SAFE_FILTER_PATH_RE;
  if (!re.test(filePath)) {
    throw new Error(`Unsafe characters in FFmpeg path: "${filePath}"`);
  }
  return filePath;
}

/**
 * Strictly escapes arbitrary user caption text for FFmpeg drawtext filtergraph values
 * paired with expansion=none (which disables %{...} text-expansion injection).
 */
export function escapeDrawtextText(input: string): string {
  return input
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '\u2019')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function hexToFfmpegColor(hex: string, alpha?: number): string {
  const clean = isValidHexColor(hex) ? hex.slice(1) : '0B0C0E';
  if (alpha !== undefined) {
    return `0x${clean}@${alpha.toFixed(2)}`;
  }
  return `0x${clean}`;
}

function getThemeColors(theme: ReelForgeSpec['project']['theme']) {
  switch (theme) {
    case 'studio-slate':
      return { bg: '#0F131A', panel: '#161B24', fg: '#F4F6FA', muted: '#A3AEBF' };
    case 'warm-editorial':
      return { bg: '#141210', panel: '#1E1A17', fg: '#F5F0E8', muted: '#B8ADA0' };
    case 'cinema-dark':
    default:
      return { bg: '#0B0C0E', panel: '#14161B', fg: '#F3F1EC', muted: '#A3A8B2' };
  }
}

function buildZoomExpression(scene: SceneSpec, frames: number): string {
  const from = Number(scene.camera.fromScale.toFixed(4));
  const delta = Number((scene.camera.toScale - scene.camera.fromScale).toFixed(4));
  const denom = Math.max(1, frames - 1);
  if (Math.abs(delta) < 0.001) {
    return `${from}`;
  }
  if (scene.camera.easing === 'linear') {
    return `${from}+(${delta})*(on/${denom})`;
  }
  if (scene.camera.easing === 'ease-out') {
    return `${from}+(${delta})*(1-(1-on/${denom})*(1-on/${denom}))`;
  }
  return `${from}+(${delta})*(0.5-0.5*cos(PI*on/${denom}))`;
}

export function buildFfmpegRenderPlan(
  spec: ReelForgeSpec,
  inputs: SceneRenderInput[],
  options: FfmpegRenderOptions,
): FfmpegRenderPlan {
  if (inputs.length !== spec.scenes.length) {
    throw new Error(
      `Input count (${inputs.length}) must match spec scenes (${spec.scenes.length})`,
    );
  }

  const profile = ASPECT_RATIO_PROFILES[options.ratio];
  const scaleFactor = options.scaleFactor ?? 1;
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0.25 || scaleFactor > 1) {
    throw new Error('scaleFactor must be between 0.25 and 1.0');
  }

  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const outW = even(profile.width * scaleFactor);
  const outH = even(profile.height * scaleFactor);
  const stageW = even(profile.stageRect.width * scaleFactor);
  const stageH = even(profile.stageRect.height * scaleFactor);
  const stageX = Math.round(profile.stageRect.x * scaleFactor);
  const stageY = Math.round(profile.stageRect.y * scaleFactor);

  const fontPath = assertSafeFfmpegPath(options.fontPath, false);
  const outputPath = assertSafeFfmpegPath(options.outputPath, true);
  const themeColors = getThemeColors(spec.project.theme);
  const bgColor = hexToFfmpegColor(themeColors.bg);
  const accentColor = hexToFfmpegColor(spec.project.accentColor);
  const fgColor = hexToFfmpegColor(themeColors.fg);
  const mutedColor = hexToFfmpegColor(themeColors.muted);

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];

  for (const input of inputs) {
    assertSafeFfmpegPath(input.imagePath, true);
    // Pin demuxer and protocol to local file only so image inputs cannot invoke network/concat protocols
    args.push('-protocol_whitelist', 'file', '-f', 'image2', '-i', input.imagePath);
  }

  const hasExternalAudio = Boolean(options.audioPath);
  if (options.audioPath) {
    assertSafeFfmpegPath(options.audioPath, true);
    args.push('-protocol_whitelist', 'file', '-i', options.audioPath);
  }

  const totalDuration = spec.scenes.reduce((acc, s) => acc + s.durationSec, 0);
  const filterChains: string[] = [];
  const concatInputs: string[] = [];

  spec.scenes.forEach((scene, idx) => {
    const frames = Math.max(1, Math.round(scene.durationSec * spec.fps));
    const zoomExpr = buildZoomExpression(scene, frames);
    const fx = Number(scene.camera.focusX.toFixed(4));
    const fy = Number(scene.camera.focusY.toFixed(4));

    const preW = even(stageW * 2);
    const preH = even(stageH * 2);
    const zoomNode = `[z${idx}]`;
    const bgNode = `[bg${idx}]`;
    const compNode = `[c${idx}]`;
    const finalNode = `[v${idx}]`;

    const xExpr = `max(0,min(iw-iw/zoom,(iw*${fx})-(iw/zoom/2)))`;
    const yExpr = `max(0,min(ih-ih/zoom,(ih*${fy})-(ih/zoom/2)))`;

    filterChains.push(
      `[${idx}:v]scale=${preW}:${preH}:force_original_aspect_ratio=decrease:flags=lanczos,` +
        `pad=${preW}:${preH}:(ow-iw)/2:(oh-ih)/2:color=${bgColor},` +
        `zoompan=z='${zoomExpr}':x='${xExpr}':y='${yExpr}':d=${frames}:s=${stageW}x${stageH}:fps=${spec.fps},` +
        `format=rgba${zoomNode}`,
    );

    filterChains.push(
      `color=c=${bgColor}:s=${outW}x${outH}:r=${spec.fps}:d=${scene.durationSec.toFixed(3)}[rawbg${idx}]`,
    );

    filterChains.push(
      `[rawbg${idx}]drawbox=x=${Math.max(0, stageX - 2)}:y=${Math.max(0, stageY - 2)}:w=${stageW + 4}:h=${stageH + 4}:color=0xFFFFFF@0.14:t=2${bgNode}`,
    );

    filterChains.push(
      `${bgNode}${zoomNode}overlay=x=${stageX}:y=${stageY}:shortest=1${compNode}`,
    );

    // Kinetic Safe-Zone Caption overlays (wrapped headline + wrapped subline)
    const layout = computeSafeCaptionLayout(
      options.ratio,
      scene.caption.position,
      scene.caption.headline,
      scene.caption.subline,
    );
    const drawFilters: string[] = [];
    const headFont = Math.max(16, Math.round(layout.headlineFontPx * scaleFactor));
    const subFont = Math.max(14, Math.round(layout.sublineFontPx * scaleFactor));
    const headLineStep = Math.round(headFont * 1.24);
    const subLineStep = Math.round(subFont * 1.32);
    const baseY = Math.round(layout.y * scaleFactor);
    const leftX = Math.round(layout.x * scaleFactor);

    const progressW = Math.max(24, Math.round((outW * (idx + 1)) / spec.scenes.length));
    drawFilters.push(
      `drawbox=x=0:y=0:w=${progressW}:h=${Math.max(4, Math.round(6 * scaleFactor))}:color=${accentColor}:t=fill`,
    );

    layout.headlineLines.forEach((line, lIdx) => {
      const escaped = escapeDrawtextText(line);
      const yPos = baseY + lIdx * headLineStep;
      const boxPad = Math.max(8, Math.round(12 * scaleFactor));
      const xExprText = options.ratio === '16:9' ? `(w-text_w)/2` : `${leftX}`;
      drawFilters.push(
        `drawtext=fontfile='${fontPath}':expansion=none:text='${escaped}':fontsize=${headFont}:fontcolor=${fgColor}:` +
          `x=${xExprText}:y=${yPos}:box=1:boxcolor=${hexToFfmpegColor(themeColors.bg, 0.86)}:boxborderw=${boxPad}`,
      );
    });

    const subBaseY = baseY + layout.headlineLines.length * headLineStep + Math.round(10 * scaleFactor);
    layout.sublineLines.forEach((subLine, sIdx) => {
      const escapedSub = escapeDrawtextText(subLine);
      const subY = subBaseY + sIdx * subLineStep;
      const boxPad = Math.max(6, Math.round(9 * scaleFactor));
      const xExprSub = options.ratio === '16:9' ? `(w-text_w)/2` : `${leftX}`;
      drawFilters.push(
        `drawtext=fontfile='${fontPath}':expansion=none:text='${escapedSub}':fontsize=${subFont}:fontcolor=${mutedColor}:` +
          `x=${xExprSub}:y=${subY}:box=1:boxcolor=${hexToFfmpegColor(themeColors.bg, 0.82)}:boxborderw=${boxPad}`,
      );
    });

    // Closing CTA pill on final scene (fits strictly within safe usable width)
    if (idx === spec.scenes.length - 1 && spec.cta.label.trim()) {
      const ctaRaw = `${spec.project.name} | ${spec.cta.label}`;
      const usableFullW = profile.width - profile.safeZone.left - profile.safeZone.right - 36;
      const ctaBaseFont = estimateTextWidthPx(ctaRaw, 24) <= usableFullW ? 24 : 20;
      const escapedCta = escapeDrawtextText(ctaRaw);
      const ctaFont = Math.max(14, Math.round(ctaBaseFont * scaleFactor));
      const ctaY = Math.round((profile.safeZone.top + 14) * scaleFactor);
      const ctaX = options.ratio === '16:9' ? '(w-text_w)/2' : `${leftX}`;
      drawFilters.push(
        `drawtext=fontfile='${fontPath}':expansion=none:text='${escapedCta}':fontsize=${ctaFont}:fontcolor=0xFFFFFF:` +
          `x=${ctaX}:y=${ctaY}:box=1:boxcolor=${accentColor}:boxborderw=${Math.max(8, Math.round(12 * scaleFactor))}`,
      );
    }

    filterChains.push(`${compNode}${drawFilters.join(',')},format=yuv420p,setsar=1${finalNode}`);
    concatInputs.push(finalNode);
  });

  filterChains.push(`${concatInputs.join('')}concat=n=${spec.scenes.length}:v=1:a=0[vout]`);

  if (hasExternalAudio) {
    const audioIdx = inputs.length;
    filterChains.push(
      `[${audioIdx}:a]aresample=48000,apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)},` +
        `loudnorm=I=${spec.audio.targetLufs}:TP=-1.5:LRA=11[aout]`,
    );
  } else if (spec.audio.bgmMood !== 'none') {
    const freq = spec.audio.bgmMood === 'cinema-sub' ? 110 : 146.83;
    filterChains.push(
      `aevalsrc='0.035*sin(2*PI*${freq}*t)*(0.7+0.3*sin(2*PI*0.5*t))+0.015*sin(2*PI*${(freq * 1.5).toFixed(2)}*t)':` +
        `s=48000:c=stereo:d=${totalDuration.toFixed(3)},afade=t=in:st=0:d=0.15,afade=t=out:st=${Math.max(0, totalDuration - 0.6).toFixed(3)}:d=0.6[aout]`,
    );
  } else {
    filterChains.push(
      `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${totalDuration.toFixed(3)}[aout]`,
    );
  }

  const filterComplex = filterChains.join(';');
  args.push('-filter_complex', filterComplex, '-map', '[vout]', '-map', '[aout]');

  if (options.encoder === 'nvenc') {
    args.push('-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '22', '-b:v', '0');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '25');
  }

  args.push(
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(spec.fps),
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    '-shortest',
    outputPath,
  );

  return {
    executable: 'ffmpeg',
    args,
    filterComplex,
    width: outW,
    height: outH,
    fps: spec.fps,
    encoder: options.encoder,
  };
}

export function buildGifExportArgs(
  inputMp4Path: string,
  outputGifPath: string,
  width = 720,
  fps = 10,
): string[] {
  assertSafeFfmpegPath(inputMp4Path, true);
  assertSafeFfmpegPath(outputGifPath, true);
  const safeW = Math.max(240, Math.min(1280, Math.round(width)));
  const safeFps = Math.max(5, Math.min(20, Math.round(fps)));
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-protocol_whitelist',
    'file',
    '-i',
    inputMp4Path,
    '-filter_complex',
    `[0:v]fps=${safeFps},scale=${safeW}:-1:flags=lanczos,split[s0][s1];` +
      `[s0]palettegen=max_colors=64:stats_mode=diff[p];` +
      `[s1][p]paletteuse=dither=bayer:bayer_scale=3`,
    '-loop',
    '0',
    outputGifPath,
  ];
}

export function formatShellPreview(executable: string, args: string[]): string {
  const quote = (token: string): string => {
    if (/^[A-Za-z0-9_./:=+-]+$/.test(token)) return token;
    return `'${token.replace(/'/g, `'\\''`)}'`;
  };
  return [executable, ...args.map(quote)].join(' ');
}

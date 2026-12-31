import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export function probeVideo(videoPath) {
  const abs = resolve(videoPath);
  if (!existsSync(abs)) {
    throw new Error(`Video file not found: ${abs}`);
  }
  const raw = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate',
      '-of',
      'json',
      abs,
    ],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const videoStream = (parsed.streams ?? []).find((s) => s.codec_type === 'video');
  const audioStream = (parsed.streams ?? []).find((s) => s.codec_type === 'audio');
  const sizeBytes = statSync(abs).size;

  return {
    path: abs,
    sizeBytes,
    sizeKB: Number((sizeBytes / 1024).toFixed(1)),
    durationSec: Number(Number(parsed.format?.duration ?? 0).toFixed(2)),
    videoCodec: videoStream?.codec_name ?? null,
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    audioCodec: audioStream?.codec_name ?? null,
  };
}

export function checkFrame0NotBlack(videoPath) {
  const abs = resolve(videoPath);
  // Extract first frame as 64x36 raw RGB and compute mean luminance (0..255)
  const buf = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      abs,
      '-frames:v',
      '1',
      '-vf',
      'scale=64:36',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { maxBuffer: 2 * 1024 * 1024 },
  );

  let sumLuma = 0;
  let nonDarkPixels = 0;
  const pixels = Math.floor(buf.length / 3);
  for (let i = 0; i < pixels; i += 1) {
    const r = buf[i * 3];
    const g = buf[i * 3 + 1];
    const b = buf[i * 3 + 2];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumLuma += luma;
    if (luma > 18) nonDarkPixels += 1;
  }
  const meanLuma = pixels > 0 ? Number((sumLuma / pixels).toFixed(2)) : 0;
  const nonDarkRatio = pixels > 0 ? Number((nonDarkPixels / pixels).toFixed(3)) : 0;

  return {
    meanLuma,
    nonDarkRatio,
    passed: meanLuma >= 12 && nonDarkRatio >= 0.15,
  };
}

export function generateContactSheet(videoPath, outputPngPath, durationSec) {
  const absIn = resolve(videoPath);
  const absOut = resolve(outputPngPath);
  const safeDur = Math.max(1, durationSec || 10);
  const fpsSample = Number((4 / safeDur).toFixed(4));

  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    absIn,
    '-vf',
    `fps=${fpsSample},scale=640:-1,tile=2x2:padding=8:margin=8:color=0x0B0C0E`,
    '-frames:v',
    '1',
    absOut,
  ]);
  return absOut;
}

export function qaVideoFile(videoPath, contactSheetPath) {
  const info = probeVideo(videoPath);
  const frame0 = checkFrame0NotBlack(videoPath);
  let sheet = null;
  if (contactSheetPath) {
    sheet = generateContactSheet(videoPath, contactSheetPath, info.durationSec);
  }
  const passed =
    Boolean(info.videoCodec) &&
    info.width >= 320 &&
    info.height >= 240 &&
    info.durationSec >= 1.5 &&
    frame0.passed;

  return {
    passed,
    info,
    frame0,
    contactSheet: sheet,
  };
}

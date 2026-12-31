import { describe, expect, it } from 'vitest';
import {
  ASPECT_RATIO_PROFILES,
  FLOWSTAGE_PRESET,
  buildFfmpegRenderPlan,
  buildGifExportArgs,
  computeSafeCaptionLayout,
  formatShellPreview,
  sampleTimelineAt,
  validateSpec,
  wrapCaptionText,
} from '../src/engine/index.ts';
import type { AspectRatioKey } from '../src/engine/index.ts';

describe('4-Ratio safe-zone layout & caption wrapping', () => {
  const allRatios: AspectRatioKey[] = ['16:9', '9:16', '1:1', '4:5'];

  it('guarantees captions stay within safe bounds and >= 24px font across all 4 ratios and positions', () => {
    for (const ratio of allRatios) {
      const profile = ASPECT_RATIO_PROFILES[ratio];
      for (const pos of ['top', 'center', 'bottom'] as const) {
        const layout = computeSafeCaptionLayout(
          ratio,
          pos,
          'Ship Launch Videos Directly From Real Product UI',
          'Playwright real capture + Colab NVENC GPU compositing',
        );
        expect(layout.withinSafeZone, `${ratio} ${pos}`).toBe(true);
        expect(layout.headlineFontPx).toBeGreaterThanOrEqual(24);
        expect(layout.x).toBe(profile.safeZone.left);
        expect(layout.y).toBeGreaterThanOrEqual(profile.safeZone.top);
        expect(layout.headlineLines.length).toBeGreaterThan(0);
        expect(layout.headlineLines.length).toBeLessThanOrEqual(3);
      }
    }
  });

  it('wraps long headlines cleanly without losing words', () => {
    const lines = wrapCaptionText('One Two Three Four Five Six Seven Eight', 14);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join(' ')).toBe('One Two Three Four Five Six Seven Eight');
  });
});

describe('FFmpeg audio modes, GIF export & shell preview quoting', () => {
  const inputs = FLOWSTAGE_PRESET.scenes.map((s, idx) => ({
    sceneId: s.id,
    imagePath: `assets/scene-${idx + 1}-${s.id}.png`,
  }));

  it('supports external TTS audio with loudnorm and silent anullsrc mode', () => {
    const withAudio = buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
      ratio: '16:9',
      encoder: 'cpu',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/with-tts.mp4',
      audioPath: 'assets/narration.mp3',
    });
    expect(withAudio.args).toContain('assets/narration.mp3');
    expect(withAudio.filterComplex).toContain('loudnorm=I=-14');

    const silentSpec = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    silentSpec.audio.bgmMood = 'none';
    const silent = buildFfmpegRenderPlan(silentSpec, inputs, {
      ratio: '1:1',
      encoder: 'cpu',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/silent.mp4',
    });
    expect(silent.filterComplex).toContain('anullsrc=');
    expect(silent.width).toBe(1080);
    expect(silent.height).toBe(1080);
  });

  it('builds clamped palettegen/paletteuse GIF export arguments', () => {
    const args = buildGifExportArgs('out/demo.mp4', 'out/demo.gif', 540, 8);
    expect(args).toContain('out/demo.mp4');
    expect(args).toContain('out/demo.gif');
    const fcIdx = args.indexOf('-filter_complex');
    expect(fcIdx).toBeGreaterThan(-1);
    expect(args[fcIdx + 1]).toContain('fps=8,scale=540:-1');
    expect(args[fcIdx + 1]).toContain('palettegen=');
    expect(args[fcIdx + 1]).toContain('paletteuse=');
  });

  it('POSIX-quotes special tokens safely in formatShellPreview', () => {
    const preview = formatShellPreview('ffmpeg', ['-i', "a'b c.png", '-y', 'out.mp4']);
    expect(preview).toBe(`ffmpeg -i 'a'\\''b c.png' -y out.mp4`);
  });

  it('clamps timeline samples cleanly at negative and beyond-end timestamps', () => {
    const neg = sampleTimelineAt(FLOWSTAGE_PRESET, -5);
    expect(neg.timeSec).toBe(0);
    expect(neg.sceneIndex).toBe(0);

    const end = sampleTimelineAt(FLOWSTAGE_PRESET, 999);
    expect(end.sceneIndex).toBe(FLOWSTAGE_PRESET.scenes.length - 1);
    expect(end.timeSec).toBe(14);
  });

  it('rejects malformed specs with invalid fps, accentColor, or empty scenes', () => {
    const bad = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    bad.fps = 24;
    bad.project.accentColor = 'red';
    bad.scenes = [];
    const res = validateSpec(bad);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.path === 'fps')).toBe(true);
    expect(res.errors.some((e) => e.path === 'project.accentColor')).toBe(true);
    expect(res.errors.some((e) => e.path === 'scenes')).toBe(true);
  });
});

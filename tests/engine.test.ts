import { describe, expect, it } from 'vitest';
import {
  ASPECT_RATIO_PROFILES,
  CUSTOM_SAAS_PRESET,
  FLOWSTAGE_PRESET,
  KEYDOCK_PRESET,
  auditSpecInvariants,
  buildFfmpegRenderPlan,
  buildGifExportArgs,
  buildTimeline,
  computeSafeCaptionLayout,
  countWords,
  easeProgress,
  escapeDrawtextText,
  formatShellPreview,
  formatTimecode,
  generateColabNotebook,
  sampleTimelineAt,
  sanitizeSlug,
  validatePublicUrl,
  validateSpec,
} from '../src/engine/index.ts';

describe('Storyboard schema validation & SSRF defense', () => {
  it('accepts all built-in presets cleanly and passes all 4 invariants', () => {
    for (const preset of [FLOWSTAGE_PRESET, KEYDOCK_PRESET, CUSTOM_SAAS_PRESET]) {
      const res = validateSpec(preset);
      expect(res.ok, JSON.stringify(res.errors)).toBe(true);
      const invs = auditSpecInvariants(preset);
      expect(invs.every((i) => i.passed)).toBe(true);
    }
  });

  it('blocks private, loopback, metadata, obfuscated IP, and non-HTTPS URLs by default', () => {
    const blocked = [
      'http://example.com',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://localhost/admin',
      'https://127.0.0.1/secret',
      'https://169.254.169.254/latest/meta-data/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://10.0.0.1/',
      'https://172.16.5.2/',
      'https://192.168.1.1/',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'https://0x7f000001/',
      'https://2130706433/',
      'https://0177.0.0.1/',
      'https://user:pass@example.com/',
      'https://intranet.internal/dashboard',
    ];
    for (const url of blocked) {
      const check = validatePublicUrl(url);
      expect(check.ok, `Expected blocked: ${url}`).toBe(false);
    }
  });

  it('allows http://127.0.0.1 only when allowLocalhost is explicitly enabled', () => {
    expect(validatePublicUrl('http://127.0.0.1:4173/').ok).toBe(false);
    expect(validatePublicUrl('http://127.0.0.1:4173/', { allowLocalhost: true }).ok).toBe(true);
    // Cloud metadata must stay blocked even with allowLocalhost=true
    expect(
      validatePublicUrl('http://169.254.169.254/latest/meta-data/', { allowLocalhost: true }).ok,
    ).toBe(false);
  });

  it('rejects path traversal in slug, scene id, and previewImage', () => {
    const mutated = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    mutated.project.slug = '../evil';
    mutated.scenes[0].previewImage = '../../etc/passwd';
    const res = validateSpec(mutated);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.path === 'project.slug')).toBe(true);
    expect(res.errors.some((e) => e.path === 'scenes[0].previewImage')).toBe(true);
  });

  it('sanitizes arbitrary project names into safe slugs', () => {
    expect(sanitizeSlug('  My Cool SaaS!! 2026  ')).toBe('my-cool-saas-2026');
    expect(sanitizeSlug('../../../etc/passwd')).toBe('etc-passwd');
    expect(sanitizeSlug('   ')).toBe('reelforge-project');
  });
});

describe('Aspect ratios, safe zones & timeline math', () => {
  it('enforces INV-PROMO-03 9:16 platform HUD exclusion margins', () => {
    const vertical = ASPECT_RATIO_PROFILES['9:16'];
    expect(vertical.width).toBe(1080);
    expect(vertical.height).toBe(1920);
    expect(vertical.safeZone.top).toBe(108);
    expect(vertical.safeZone.bottom).toBe(320);
    expect(vertical.safeZone.right).toBe(120);

    const layout = computeSafeCaptionLayout(
      '9:16',
      'bottom',
      'Stop Reading 3,000-Line n8n JSON Diffs',
      'Semantic visual graph diff with zero position noise',
    );
    expect(layout.withinSafeZone).toBe(true);
    expect(layout.headlineFontPx).toBeGreaterThanOrEqual(24);
    expect(layout.y).toBeGreaterThanOrEqual(vertical.safeZone.top);
    expect(layout.x).toBe(vertical.safeZone.left);
    expect(layout.maxWidth).toBe(vertical.width - vertical.safeZone.left - vertical.safeZone.right);
  });

  it('flags INV-PROMO-01 violation when Frame-0 headline exceeds 8 words', () => {
    const badHook = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    badHook.scenes[0].caption.headline =
      'This opening hook sentence definitely has way more than eight total words';
    const invs = auditSpecInvariants(badHook);
    const inv1 = invs.find((i) => i.id === 'INV-PROMO-01');
    expect(inv1?.passed).toBe(false);
    expect(countWords(badHook.scenes[0].caption.headline)).toBeGreaterThan(8);
  });

  it('samples timeline smoothly and keeps Frame-0 opacity at 1.0 immediately', () => {
    const plan = buildTimeline(FLOWSTAGE_PRESET);
    expect(plan.totalDurationSec).toBe(14);
    expect(plan.segments).toHaveLength(4);

    const frame0 = sampleTimelineAt(FLOWSTAGE_PRESET, 0);
    expect(frame0.sceneIndex).toBe(0);
    expect(frame0.captionOpacity).toBe(1);
    expect(frame0.camera.scale).toBeCloseTo(FLOWSTAGE_PRESET.scenes[0].camera.fromScale, 3);
    expect(formatTimecode(65.42)).toBe('01:05.4');

    const midScene2 = sampleTimelineAt(FLOWSTAGE_PRESET, 5.25);
    expect(midScene2.sceneIndex).toBe(1);
    expect(midScene2.progress).toBeCloseTo(0.5, 2);
    expect(easeProgress(0.5, 'ease-in-out')).toBeCloseTo(0.5, 4);
    expect(easeProgress(0, 'ease-out')).toBe(0);
    expect(easeProgress(1, 'ease-out')).toBe(1);
  });
});

describe('FFmpeg filtergraph compiler & Colab export security', () => {
  it('neutralizes FFmpeg drawtext injection characters and shell metacharacters', () => {
    const hostile = "Hello:world; $(rm -rf /); [0:v] 'quoted' 100% \\path\ninjected";
    const escaped = escapeDrawtextText(hostile);
    expect(escaped).not.toContain('\n');
    expect(escaped).not.toContain("'");
    expect(escaped).toContain('\\:');
    expect(escaped).toContain('\\;');
    expect(escaped).toContain('\\[');
    expect(escaped).toContain('\\]');
    // Plan must set expansion=none so % / %{...} is never expanded by FFmpeg
    const inputs = FLOWSTAGE_PRESET.scenes.map((s, idx) => ({
      sceneId: s.id,
      imagePath: `assets/scene-${idx + 1}.png`,
    }));
    const plan = buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
      ratio: '16:9',
      encoder: 'cpu',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/test.mp4',
    });
    expect(plan.filterComplex).toContain('expansion=none');
  });

  it('builds safe argv arrays for both nvenc GPU and libx264 CPU without shell concatenation', () => {
    const inputs = FLOWSTAGE_PRESET.scenes.map((s, idx) => ({
      sceneId: s.id,
      imagePath: `assets/scene-${idx + 1}-${s.id}.png`,
    }));

    const gpuPlan = buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
      ratio: '16:9',
      encoder: 'nvenc',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/flowstage-16x9.mp4',
    });
    expect(gpuPlan.args).toContain('h264_nvenc');
    expect(gpuPlan.args).toContain('-filter_complex');
    expect(gpuPlan.width).toBe(1920);
    expect(gpuPlan.height).toBe(1080);

    const cpuPlan = buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
      ratio: '9:16',
      encoder: 'cpu',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/flowstage-9x16.mp4',
      scaleFactor: 0.5,
    });
    expect(cpuPlan.args).toContain('libx264');
    expect(cpuPlan.width).toBe(540);
    expect(cpuPlan.height).toBe(960);

    const preview = formatShellPreview(gpuPlan.executable, gpuPlan.args);
    expect(preview.startsWith('ffmpeg ')).toBe(true);
  });

  it('blocks path traversal and leading-dash option injection in FFmpeg paths', () => {
    const inputs = FLOWSTAGE_PRESET.scenes.map((s, idx) => ({
      sceneId: s.id,
      imagePath: idx === 0 ? '-evil-option.png' : `assets/scene-${idx + 1}.png`,
    }));

    expect(() =>
      buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
        ratio: '16:9',
        encoder: 'cpu',
        fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        outputPath: 'out/test.mp4',
      }),
    ).toThrow(/option injection/i);

    expect(() =>
      buildGifExportArgs('out/in.mp4', '../escape.gif'),
    ).toThrow(/traversal/i);
  });

  it('generates a valid nbformat 4.5 Google Colab GPU notebook embedding the Base64 spec', () => {
    const nb = generateColabNotebook(KEYDOCK_PRESET);
    expect(nb.nbformat).toBe(4);
    expect(nb.metadata.accelerator).toBe('GPU');
    expect(nb.metadata.colab.gpuType).toBe('T4');
    const joined = nb.cells.map((c) => c.source.join('')).join('\n');
    expect(joined).toContain('h264_nvenc');
    expect(joined).toContain('reelforge_gpu_render.py');
    const match = joined.match(/SPEC_B64 = "([A-Za-z0-9+/=]+)"/);
    expect(match).not.toBeNull();
    const decoded = JSON.parse(Buffer.from(match![1], 'base64').toString('utf8'));
    expect(decoded.project.slug).toBe('keydock');
  });
});

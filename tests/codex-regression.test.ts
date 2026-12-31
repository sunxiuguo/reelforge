import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FLOWSTAGE_PRESET,
  KEYDOCK_PRESET,
  auditSpecInvariants,
  buildFfmpegRenderPlan,
  computeSafeCaptionLayout,
  generateColabNotebook,
  isPrivateOrReservedIpAddress,
  validateSpec,
} from '../src/engine/index.ts';

describe('Codex Astra P0/P1 Security & Parity Regressions', () => {
  it('P0-01: Base64-encodes spec in Colab notebook so Python triple-quote injection is impossible', () => {
    const hostile = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    hostile.scenes[0].caption.headline = `Breakout '''\nimport os; os.system('id')\n'''`;
    const nb = generateColabNotebook(hostile);

    // Every cell must have a unique nbformat 4.5 id
    const ids = nb.cells.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);
    }

    const specCell = nb.cells.find((c) => c.id === 'reelforge-spec');
    expect(specCell).toBeDefined();
    const src = specCell!.source.join('');
    expect(src).toContain('SPEC_B64 = "');
    expect(src).not.toContain("os.system('id')");
    expect(src).not.toContain("'''");

    // Verify decoded Base64 round-trips exact hostile headline safely
    const match = src.match(/SPEC_B64 = "([A-Za-z0-9+/=]+)"/);
    expect(match).not.toBeNull();
    const decoded = JSON.parse(Buffer.from(match![1], 'base64').toString('utf8'));
    expect(decoded.scenes[0].caption.headline).toBe(hostile.scenes[0].caption.headline);
  });

  it('P1-01: classifies private/loopback/IPv4-mapped-IPv6 DNS records as non-public', () => {
    expect(isPrivateOrReservedIpAddress('127.0.0.1', false)).toBe(true);
    expect(isPrivateOrReservedIpAddress('127.0.0.1', true)).toBe(false);
    expect(isPrivateOrReservedIpAddress('169.254.169.254', true)).toBe(true);
    expect(isPrivateOrReservedIpAddress('10.20.30.40', true)).toBe(true);
    expect(isPrivateOrReservedIpAddress('::ffff:127.0.0.1', false)).toBe(true);
    expect(isPrivateOrReservedIpAddress('::ffff:169.254.169.254', true)).toBe(true);
    expect(isPrivateOrReservedIpAddress('fc00::1', true)).toBe(true);
    expect(isPrivateOrReservedIpAddress('fe80::1', true)).toBe(true);
    expect(isPrivateOrReservedIpAddress('185.199.108.153', false)).toBe(false);
  });

  it('P1-03: pins local image/audio FFmpeg inputs to file protocol and blocks URI schemes', () => {
    const inputs = FLOWSTAGE_PRESET.scenes.map((s, idx) => ({
      sceneId: s.id,
      imagePath: `assets/scene-${idx + 1}.png`,
    }));
    const plan = buildFfmpegRenderPlan(FLOWSTAGE_PRESET, inputs, {
      ratio: '16:9',
      encoder: 'cpu',
      fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      outputPath: 'out/flowstage.mp4',
    });
    expect(plan.args).toContain('-protocol_whitelist');
    expect(plan.args).toContain('file');
    expect(plan.args).toContain('-f');
    expect(plan.args).toContain('image2');

    expect(() =>
      buildFfmpegRenderPlan(
        FLOWSTAGE_PRESET,
        inputs.map((x, idx) =>
          idx === 0 ? { ...x, imagePath: 'http://169.254.169.254/latest' } : x,
        ),
        {
          ratio: '16:9',
          encoder: 'cpu',
          fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
          outputPath: 'out/flowstage.mp4',
        },
      ),
    ).toThrow(/protocol/i);
  });

  it('P1-04: wraps 9:16 headlines AND sublines inside usable width without overflow', () => {
    for (const preset of [FLOWSTAGE_PRESET, KEYDOCK_PRESET]) {
      for (const scene of preset.scenes) {
        const layout = computeSafeCaptionLayout(
          '9:16',
          scene.caption.position,
          scene.caption.headline,
          scene.caption.subline,
        );
        expect(layout.withinSafeZone, `${preset.project.slug}/${scene.id}`).toBe(true);
        expect(layout.headlineFontPx).toBeGreaterThanOrEqual(24);
        if (scene.caption.subline) {
          expect(layout.sublineLines.length).toBeGreaterThanOrEqual(1);
          expect(layout.sublineLines.length).toBeLessThanOrEqual(2);
          expect(layout.sublineFontPx).toBeGreaterThanOrEqual(24);
        }
      }
    }

    // Specific Codex Round-2 regression: wide uppercase words must wrap & 1:1 subline must stay >= 24px
    const wide916 = computeSafeCaptionLayout(
      '9:16',
      'bottom',
      'Windows Workflow Management UI',
      'Semantic visual graph diff with zero position noise',
    );
    expect(wide916.headlineLines.length).toBeGreaterThanOrEqual(2);
    expect(wide916.withinSafeZone).toBe(true);

    const long11 = computeSafeCaptionLayout(
      '1:1',
      'bottom',
      'Launch today',
      'www.mycompany.com/workflows/automated-approvals-and-reviews/details',
    );
    expect(long11.sublineFontPx).toBeGreaterThanOrEqual(24);
    expect(long11.sublineLines.length).toBe(2);
    expect(long11.withinSafeZone).toBe(true);
  });

  it('P1-06: rejects non-string optional fields (utmSource, voiceover, accentBadge) cleanly', () => {
    const mutated = JSON.parse(JSON.stringify(FLOWSTAGE_PRESET));
    mutated.cta.utmSource = 12345;
    mutated.scenes[0].voiceover = { nested: true };
    const res = validateSpec(mutated);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.path === 'cta.utmSource')).toBe(true);
    expect(res.errors.some((e) => e.path === 'scenes[0].voiceover')).toBe(true);

    // Also verify auditSpecInvariants never throws on valid normalized spec
    const valid = validateSpec(FLOWSTAGE_PRESET);
    expect(valid.ok).toBe(true);
    expect(auditSpecInvariants(valid.spec!).every((i) => i.passed)).toBe(true);
  });

  it('P1-02/P1-05: Python GPU renderer validates specs strictly and rejects scene ID traversal', () => {
    const pyScript = resolve(process.cwd(), 'colab/reelforge_gpu_render.py');
    const out = execFileSync(
      'python3',
      [
        '-c',
        `
import importlib.util, json
spec_loader = importlib.util.spec_from_file_location("rf", ${JSON.stringify(pyScript)})
mod = importlib.util.module_from_spec(spec_loader)
spec_loader.loader.exec_module(mod)

# Valid FlowStage spec passes
valid = json.loads(${JSON.stringify(JSON.stringify(FLOWSTAGE_PRESET))})
mod.validate_spec(valid, check_dns=False)

# Scene ID traversal & Codex Round-2 bad action/type cases must all raise ValueError
cases = [
    lambda d: d["scenes"][0].__setitem__("id", "../../evil"),
    lambda d: d["scenes"][0].__setitem__("actions", [{"type": "click"}]),
    lambda d: d["scenes"][0].__setitem__("actions", [{"type": "wait", "ms": 3600000}]),
    lambda d: d["scenes"][0].__setitem__("voiceover", {"bad": 1}),
    lambda d: d["scenes"][0].__setitem__("voiceover", None),
    lambda d: d["scenes"][0]["caption"].__setitem__("subline", 123),
    lambda d: d["scenes"][0]["caption"].__setitem__("subline", None),
    lambda d: d["project"].pop("accentColor"),
    lambda d: d["project"].__setitem__("accentColor", "#123456\\n"),
    lambda d: d.__setitem__("cta", None),
    lambda d: d["cta"].__setitem__("url", "https://"),
]
for idx, mut in enumerate(cases):
    bad = json.loads(${JSON.stringify(JSON.stringify(FLOWSTAGE_PRESET))})
    mut(bad)
    try:
        mod.validate_spec(bad, check_dns=False)
        raise AssertionError(f"Expected ValueError for case {idx}")
    except ValueError:
        pass

# Layout wrapping matches 9:16 safe bounds and splits long unbreakable URLs cleanly >=24px
layout = mod.compute_safe_caption_layout("9:16", "bottom", "Windows Workflow Management UI", valid["scenes"][2]["caption"]["subline"])
assert len(layout["head_lines"]) >= 2
assert len(layout["sub_lines"]) >= 2
assert layout["sub_font"] >= 24
long_sub = mod.compute_safe_caption_layout("1:1", "bottom", "Launch today", "www.mycompany.com/workflows/automated-approvals-and-reviews/details")
assert long_sub["sub_font"] >= 24
assert len(long_sub["sub_lines"]) == 2
print("PYTHON_PARITY_OK")
`,
      ],
      { encoding: 'utf8' },
    );
    expect(out.trim()).toBe('PYTHON_PARITY_OK');
  });
});

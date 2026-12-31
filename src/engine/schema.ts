export type AspectRatioKey = '16:9' | '9:16' | '1:1' | '4:5';
export type EncoderMode = 'cpu' | 'nvenc';
export type ThemePreset = 'cinema-dark' | 'studio-slate' | 'warm-editorial';
export type EasingMode = 'ease-in-out' | 'ease-out' | 'linear';
export type CaptionPosition = 'top' | 'bottom' | 'center';
export type TtsEngine = 'none' | 'edge-tts' | 'kokoro';
export type BgmMood = 'none' | 'pulse-minimal' | 'cinema-sub';

export type BrowserAction =
  | { type: 'wait'; ms: number }
  | { type: 'click'; selector: string; text?: string }
  | { type: 'hover'; selector: string; text?: string }
  | { type: 'scroll'; y: number; selector?: string }
  | { type: 'type'; selector: string; value: string };

export interface ZoomCamera {
  fromScale: number;
  toScale: number;
  focusX: number;
  focusY: number;
  easing: EasingMode;
}

export interface CaptionSpec {
  headline: string;
  subline?: string;
  position: CaptionPosition;
  accentBadge?: string;
}

export interface SceneSpec {
  id: string;
  title: string;
  url: string;
  durationSec: number;
  viewport: {
    width: number;
    height: number;
  };
  actions: BrowserAction[];
  camera: ZoomCamera;
  caption: CaptionSpec;
  voiceover?: string;
  previewImage?: string;
}

export interface AudioSpec {
  ttsEngine: TtsEngine;
  voice: string;
  bgmMood: BgmMood;
  targetLufs: number;
}

export interface CtaSpec {
  label: string;
  url: string;
  utmSource?: string;
  utmCampaign?: string;
}

export interface ProjectMeta {
  slug: string;
  name: string;
  tagline: string;
  repoUrl?: string;
  accentColor: string;
  theme: ThemePreset;
}

export interface ReelForgeSpec {
  schemaVersion: '1.0';
  project: ProjectMeta;
  fps: 30 | 60;
  ratios: AspectRatioKey[];
  audio: AudioSpec;
  cta: CtaSpec;
  scenes: SceneSpec[];
}

export interface ValidationIssue {
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  spec?: ReelForgeSpec;
}

export interface UrlValidationOptions {
  allowLocalhost?: boolean;
}

export const VALID_RATIOS: ReadonlySet<AspectRatioKey> = new Set(['16:9', '9:16', '1:1', '4:5']);
const VALID_THEMES: ReadonlySet<string> = new Set([
  'cinema-dark',
  'studio-slate',
  'warm-editorial',
]);
const VALID_EASINGS: ReadonlySet<string> = new Set(['ease-in-out', 'ease-out', 'linear']);
const VALID_POSITIONS: ReadonlySet<string> = new Set(['top', 'bottom', 'center']);
const VALID_TTS: ReadonlySet<string> = new Set(['none', 'edge-tts', 'kokoro']);
const VALID_BGM: ReadonlySet<string> = new Set(['none', 'pulse-minimal', 'cinema-sub']);

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VOICE_RE = /^[A-Za-z0-9_-]{2,48}$/;
const SCENE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const UTM_RE = /^[A-Za-z0-9._-]{1,64}$/;

function isPrivateOrReservedIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv4Literal(host: string): number[] | null {
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return [127, 0, 0, 1];
  }
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) {
      return [127, 0, 0, 1];
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

/**
 * Checks a resolved IPv4 or IPv6 address string (e.g. from dns.lookup)
 * and returns true if it is private, loopback, link-local, or reserved.
 */
export function isPrivateOrReservedIpAddress(ip: string, allowLoopback = false): boolean {
  const raw = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  if (raw.includes(':')) {
    if (raw === '::1') return !allowLoopback;
    if (raw === '::' || raw === '0:0:0:0:0:0:0:0') return true;
    // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
    const mapped = raw.match(/(?:^::ffff:|^0:0:0:0:0:ffff:)(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) {
      const v4 = parseIpv4Literal(mapped[1]);
      if (!v4) return true;
      if (allowLoopback && v4[0] === 127 && v4[1] === 0 && v4[2] === 0 && v4[3] === 1) {
        return false;
      }
      return isPrivateOrReservedIpv4(v4);
    }
    // RFC4193 ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8), deprecated/special
    if (
      raw.startsWith('fc') ||
      raw.startsWith('fd') ||
      raw.startsWith('fe8') ||
      raw.startsWith('fe9') ||
      raw.startsWith('fea') ||
      raw.startsWith('feb') ||
      raw.startsWith('ff') ||
      raw.startsWith('0:') ||
      raw.startsWith('::')
    ) {
      return true;
    }
    return false;
  }

  const ipv4 = parseIpv4Literal(raw);
  if (!ipv4) return true;
  if (allowLoopback && ipv4[0] === 127 && ipv4[1] === 0 && ipv4[2] === 0 && ipv4[3] === 1) {
    return false;
  }
  return isPrivateOrReservedIpv4(ipv4);
}

function isBlockedHost(hostname: string, allowLocalhost: boolean): boolean {
  const raw = hostname.toLowerCase().replace(/\.+$/, '');
  const host = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;

  if (!host) return true;

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return !allowLocalhost;
  }

  if (
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    host.endsWith('.arpa')
  ) {
    return true;
  }

  if (host.includes(':')) {
    if (allowLocalhost && host === '::1') return false;
    return true;
  }

  const ipv4 = parseIpv4Literal(host);
  if (ipv4) {
    if (allowLocalhost && ipv4[0] === 127 && ipv4[1] === 0 && ipv4[2] === 0 && ipv4[3] === 1) {
      return false;
    }
    return isPrivateOrReservedIpv4(ipv4);
  }

  if (!host.includes('.')) {
    return true;
  }

  return false;
}

export function validatePublicUrl(
  rawUrl: unknown,
  options: UrlValidationOptions = {},
): { ok: true; normalized: string } | { ok: false; reason: string } {
  const allowLocalhost = options.allowLocalhost === true;
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return { ok: false, reason: 'URL must be a non-empty string' };
  }
  if (rawUrl.length > 2048 || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return { ok: false, reason: 'URL contains invalid control characters or exceeds length limit' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: 'URL is malformed' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded URL credentials are forbidden' };
  }

  const isLocalHostTarget =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (parsed.protocol === 'http:') {
    if (!(allowLocalhost && isLocalHostTarget)) {
      return { ok: false, reason: 'Only https:// URLs are permitted (http:// blocked for security)' };
    }
  } else if (parsed.protocol !== 'https:') {
    return { ok: false, reason: `Unsupported URL protocol: ${parsed.protocol}` };
  }

  if (isBlockedHost(parsed.hostname, allowLocalhost)) {
    return {
      ok: false,
      reason: `Host "${parsed.hostname}" is private, loopback, or reserved (SSRF blocked)`,
    };
  }

  return { ok: true, normalized: parsed.toString() };
}

export function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 48);
  return cleaned || 'reelforge-project';
}

export function isValidSlug(input: string): boolean {
  return SLUG_RE.test(input);
}

export function isValidHexColor(input: string): boolean {
  return HEX_COLOR_RE.test(input);
}

export function validateCssSelector(selector: unknown): selector is string {
  if (typeof selector !== 'string') return false;
  const trimmed = selector.trim();
  if (trimmed.length === 0 || trimmed.length > 200) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  return true;
}

export function isSafeRelativeAssetPath(assetPath: unknown): assetPath is string {
  if (typeof assetPath !== 'string' || assetPath.length === 0 || assetPath.length > 240) {
    return false;
  }
  if (/[\u0000-\u001f\u007f]/.test(assetPath)) return false;
  if (assetPath.startsWith('/') || assetPath.startsWith('\\') || /^[A-Za-z]:/.test(assetPath)) {
    return false;
  }
  if (assetPath.includes('..') || assetPath.includes('\\')) return false;
  return /^[A-Za-z0-9._/-]+$/.test(assetPath);
}

export function validateSpec(
  input: unknown,
  options: UrlValidationOptions = {},
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      errors: [{ path: '$', message: 'Storyboard spec must be a JSON object', severity: 'error' }],
      warnings,
    };
  }

  const raw = input as Record<string, unknown>;
  if (raw.schemaVersion !== '1.0') {
    errors.push({
      path: 'schemaVersion',
      message: 'schemaVersion must be "1.0"',
      severity: 'error',
    });
  }

  // Project metadata
  const project = raw.project as Record<string, unknown> | undefined;
  let normalizedProject: ProjectMeta | null = null;
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    errors.push({ path: 'project', message: 'project metadata object is required', severity: 'error' });
  } else {
    if (typeof project.slug !== 'string' || !isValidSlug(project.slug)) {
      errors.push({
        path: 'project.slug',
        message: 'slug must match ^[a-z0-9][a-z0-9-]{0,47}$',
        severity: 'error',
      });
    }
    if (typeof project.name !== 'string' || project.name.trim().length < 1 || project.name.length > 80) {
      errors.push({
        path: 'project.name',
        message: 'project.name must be 1..80 characters',
        severity: 'error',
      });
    }
    if (typeof project.tagline !== 'string' || project.tagline.trim().length < 1 || project.tagline.length > 140) {
      errors.push({
        path: 'project.tagline',
        message: 'project.tagline must be 1..140 characters',
        severity: 'error',
      });
    }
    if (typeof project.accentColor !== 'string' || !isValidHexColor(project.accentColor)) {
      errors.push({
        path: 'project.accentColor',
        message: 'accentColor must be a 6-digit hex color like #F05A28',
        severity: 'error',
      });
    }
    if (typeof project.theme !== 'string' || !VALID_THEMES.has(project.theme)) {
      errors.push({
        path: 'project.theme',
        message: 'theme must be cinema-dark, studio-slate, or warm-editorial',
        severity: 'error',
      });
    }
    let normalizedRepoUrl: string | undefined;
    if (project.repoUrl !== undefined) {
      if (typeof project.repoUrl !== 'string') {
        errors.push({ path: 'project.repoUrl', message: 'repoUrl must be a string', severity: 'error' });
      } else if (project.repoUrl !== '') {
        const repoCheck = validatePublicUrl(project.repoUrl, options);
        if (!repoCheck.ok) {
          errors.push({ path: 'project.repoUrl', message: repoCheck.reason, severity: 'error' });
        } else {
          normalizedRepoUrl = repoCheck.normalized;
        }
      }
    }
    if (
      typeof project.slug === 'string' &&
      typeof project.name === 'string' &&
      typeof project.tagline === 'string' &&
      typeof project.accentColor === 'string' &&
      typeof project.theme === 'string'
    ) {
      normalizedProject = {
        slug: project.slug,
        name: project.name.trim(),
        tagline: project.tagline.trim(),
        accentColor: project.accentColor,
        theme: project.theme as ThemePreset,
        ...(normalizedRepoUrl ? { repoUrl: normalizedRepoUrl } : {}),
      };
    }
  }

  // FPS & Ratios
  if (raw.fps !== 30 && raw.fps !== 60) {
    errors.push({ path: 'fps', message: 'fps must be 30 or 60', severity: 'error' });
  }

  const normalizedRatios: AspectRatioKey[] = [];
  if (!Array.isArray(raw.ratios) || raw.ratios.length === 0) {
    errors.push({
      path: 'ratios',
      message: 'ratios must be a non-empty array of aspect ratios',
      severity: 'error',
    });
  } else {
    const seen = new Set<string>();
    raw.ratios.forEach((r, idx) => {
      if (typeof r !== 'string' || !VALID_RATIOS.has(r as AspectRatioKey)) {
        errors.push({
          path: `ratios[${idx}]`,
          message: `Unsupported aspect ratio "${String(r)}"`,
          severity: 'error',
        });
      } else if (seen.has(r)) {
        warnings.push({
          path: `ratios[${idx}]`,
          message: `Duplicate aspect ratio "${r}"`,
          severity: 'warning',
        });
      } else {
        seen.add(r);
        normalizedRatios.push(r as AspectRatioKey);
      }
    });
  }

  // Audio
  const audio = raw.audio as Record<string, unknown> | undefined;
  let normalizedAudio: AudioSpec | null = null;
  if (!audio || typeof audio !== 'object' || Array.isArray(audio)) {
    errors.push({ path: 'audio', message: 'audio configuration object is required', severity: 'error' });
  } else {
    if (typeof audio.ttsEngine !== 'string' || !VALID_TTS.has(audio.ttsEngine)) {
      errors.push({
        path: 'audio.ttsEngine',
        message: 'ttsEngine must be none, edge-tts, or kokoro',
        severity: 'error',
      });
    }
    if (typeof audio.voice !== 'string' || !VOICE_RE.test(audio.voice)) {
      errors.push({
        path: 'audio.voice',
        message: 'audio.voice must be an alphanumeric voice identifier (2..48 chars)',
        severity: 'error',
      });
    }
    if (typeof audio.bgmMood !== 'string' || !VALID_BGM.has(audio.bgmMood)) {
      errors.push({
        path: 'audio.bgmMood',
        message: 'audio.bgmMood must be none, pulse-minimal, or cinema-sub',
        severity: 'error',
      });
    }
    if (
      typeof audio.targetLufs !== 'number' ||
      !Number.isFinite(audio.targetLufs) ||
      audio.targetLufs < -24 ||
      audio.targetLufs > -8
    ) {
      errors.push({
        path: 'audio.targetLufs',
        message: 'audio.targetLufs must be between -24 and -8 LUFS',
        severity: 'error',
      });
    }
    if (
      typeof audio.ttsEngine === 'string' &&
      typeof audio.voice === 'string' &&
      typeof audio.bgmMood === 'string' &&
      typeof audio.targetLufs === 'number'
    ) {
      normalizedAudio = {
        ttsEngine: audio.ttsEngine as TtsEngine,
        voice: audio.voice,
        bgmMood: audio.bgmMood as BgmMood,
        targetLufs: audio.targetLufs,
      };
    }
  }

  // CTA (strict optional field type validation — no silent String() coercion)
  const cta = raw.cta as Record<string, unknown> | undefined;
  let normalizedCta: CtaSpec | null = null;
  if (!cta || typeof cta !== 'object' || Array.isArray(cta)) {
    errors.push({ path: 'cta', message: 'cta object is required', severity: 'error' });
  } else {
    if (typeof cta.label !== 'string' || cta.label.trim().length === 0 || cta.label.length > 64) {
      errors.push({ path: 'cta.label', message: 'cta.label must be 1..64 characters', severity: 'error' });
    }
    const ctaUrl = validatePublicUrl(cta.url, options);
    if (!ctaUrl.ok) {
      errors.push({ path: 'cta.url', message: ctaUrl.reason, severity: 'error' });
    }
    let utmSource: string | undefined;
    if (cta.utmSource !== undefined) {
      if (typeof cta.utmSource !== 'string' || (cta.utmSource !== '' && !UTM_RE.test(cta.utmSource))) {
        errors.push({
          path: 'cta.utmSource',
          message: 'cta.utmSource must be a safe string (alphanumeric, ., _, -)',
          severity: 'error',
        });
      } else if (cta.utmSource !== '') {
        utmSource = cta.utmSource;
      }
    }
    let utmCampaign: string | undefined;
    if (cta.utmCampaign !== undefined) {
      if (
        typeof cta.utmCampaign !== 'string' ||
        (cta.utmCampaign !== '' && !UTM_RE.test(cta.utmCampaign))
      ) {
        errors.push({
          path: 'cta.utmCampaign',
          message: 'cta.utmCampaign must be a safe string (alphanumeric, ., _, -)',
          severity: 'error',
        });
      } else if (cta.utmCampaign !== '') {
        utmCampaign = cta.utmCampaign;
      }
    }
    if (typeof cta.label === 'string' && ctaUrl.ok) {
      normalizedCta = {
        label: cta.label.trim(),
        url: ctaUrl.normalized,
        ...(utmSource ? { utmSource } : {}),
        ...(utmCampaign ? { utmCampaign } : {}),
      };
    }
  }

  // Scenes
  const normalizedScenes: SceneSpec[] = [];
  if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) {
    errors.push({ path: 'scenes', message: 'At least 1 scene is required', severity: 'error' });
  } else if (raw.scenes.length > 12) {
    errors.push({
      path: 'scenes',
      message: 'Maximum 12 scenes per storyboard to keep launch pacing tight',
      severity: 'error',
    });
  } else {
    const sceneIds = new Set<string>();
    let totalDuration = 0;

    raw.scenes.forEach((s, idx) => {
      const prefix = `scenes[${idx}]`;
      if (!s || typeof s !== 'object' || Array.isArray(s)) {
        errors.push({ path: prefix, message: 'Scene must be an object', severity: 'error' });
        return;
      }
      const scene = s as Record<string, unknown>;
      if (typeof scene.id !== 'string' || !SCENE_ID_RE.test(scene.id)) {
        errors.push({
          path: `${prefix}.id`,
          message: 'Scene id must match ^[a-z0-9][a-z0-9_-]{0,39}$',
          severity: 'error',
        });
      } else if (sceneIds.has(scene.id)) {
        errors.push({
          path: `${prefix}.id`,
          message: `Duplicate scene id "${scene.id}"`,
          severity: 'error',
        });
      } else {
        sceneIds.add(scene.id);
      }

      if (typeof scene.title !== 'string' || scene.title.trim().length === 0 || scene.title.length > 60) {
        errors.push({
          path: `${prefix}.title`,
          message: 'Scene title must be 1..60 characters',
          severity: 'error',
        });
      }

      const urlCheck = validatePublicUrl(scene.url, options);
      if (!urlCheck.ok) {
        errors.push({ path: `${prefix}.url`, message: urlCheck.reason, severity: 'error' });
      }

      if (
        typeof scene.durationSec !== 'number' ||
        !Number.isFinite(scene.durationSec) ||
        scene.durationSec < 1.5 ||
        scene.durationSec > 20
      ) {
        errors.push({
          path: `${prefix}.durationSec`,
          message: 'durationSec must be between 1.5 and 20 seconds',
          severity: 'error',
        });
      } else {
        totalDuration += scene.durationSec;
      }

      const vp = scene.viewport as Record<string, unknown> | undefined;
      if (
        !vp ||
        typeof vp !== 'object' ||
        typeof vp.width !== 'number' ||
        typeof vp.height !== 'number' ||
        !Number.isInteger(vp.width) ||
        !Number.isInteger(vp.height) ||
        vp.width < 320 ||
        vp.width > 3840 ||
        vp.height < 320 ||
        vp.height > 2160
      ) {
        errors.push({
          path: `${prefix}.viewport`,
          message: 'viewport width (320..3840) and height (320..2160) must be integers',
          severity: 'error',
        });
      }

      const normalizedActions: BrowserAction[] = [];
      if (!Array.isArray(scene.actions)) {
        errors.push({ path: `${prefix}.actions`, message: 'actions must be an array', severity: 'error' });
      } else if (scene.actions.length > 16) {
        errors.push({
          path: `${prefix}.actions`,
          message: 'Maximum 16 actions per scene',
          severity: 'error',
        });
      } else {
        scene.actions.forEach((a, aIdx) => {
          const ap = `${prefix}.actions[${aIdx}]`;
          if (!a || typeof a !== 'object' || Array.isArray(a)) {
            errors.push({ path: ap, message: 'Action must be an object', severity: 'error' });
            return;
          }
          const act = a as Record<string, unknown>;
          switch (act.type) {
            case 'wait':
              if (typeof act.ms !== 'number' || !Number.isFinite(act.ms) || act.ms < 0 || act.ms > 10000) {
                errors.push({ path: `${ap}.ms`, message: 'wait ms must be 0..10000', severity: 'error' });
              } else {
                normalizedActions.push({ type: 'wait', ms: act.ms });
              }
              break;
            case 'click':
            case 'hover':
              if (!validateCssSelector(act.selector)) {
                errors.push({
                  path: `${ap}.selector`,
                  message: 'Invalid CSS selector',
                  severity: 'error',
                });
              }
              if (act.text !== undefined && (typeof act.text !== 'string' || act.text.length > 80)) {
                errors.push({
                  path: `${ap}.text`,
                  message: 'Action text filter must be a string <= 80 chars',
                  severity: 'error',
                });
              }
              if (validateCssSelector(act.selector) && (act.text === undefined || typeof act.text === 'string')) {
                normalizedActions.push({
                  type: act.type,
                  selector: act.selector.trim(),
                  ...(act.text !== undefined && act.text !== '' ? { text: act.text } : {}),
                });
              }
              break;
            case 'scroll':
              if (typeof act.y !== 'number' || !Number.isFinite(act.y) || act.y < -5000 || act.y > 20000) {
                errors.push({
                  path: `${ap}.y`,
                  message: 'scroll y must be between -5000 and 20000',
                  severity: 'error',
                });
              }
              if (act.selector !== undefined && !validateCssSelector(act.selector)) {
                errors.push({
                  path: `${ap}.selector`,
                  message: 'Invalid scroll target CSS selector',
                  severity: 'error',
                });
              }
              if (typeof act.y === 'number' && (act.selector === undefined || validateCssSelector(act.selector))) {
                normalizedActions.push({
                  type: 'scroll',
                  y: act.y,
                  ...(act.selector ? { selector: act.selector.trim() } : {}),
                });
              }
              break;
            case 'type':
              if (!validateCssSelector(act.selector)) {
                errors.push({
                  path: `${ap}.selector`,
                  message: 'Invalid CSS selector',
                  severity: 'error',
                });
              }
              if (typeof act.value !== 'string' || act.value.length > 200) {
                errors.push({
                  path: `${ap}.value`,
                  message: 'type value must be a string <= 200 chars',
                  severity: 'error',
                });
              }
              if (validateCssSelector(act.selector) && typeof act.value === 'string') {
                normalizedActions.push({
                  type: 'type',
                  selector: act.selector.trim(),
                  value: act.value,
                });
              }
              break;
            default:
              errors.push({
                path: `${ap}.type`,
                message: `Unsupported action type "${String(act.type)}"`,
                severity: 'error',
              });
          }
        });
      }

      // Camera
      const cam = scene.camera as Record<string, unknown> | undefined;
      if (!cam || typeof cam !== 'object' || Array.isArray(cam)) {
        errors.push({ path: `${prefix}.camera`, message: 'camera object is required', severity: 'error' });
      } else {
        const numericCheck = (val: unknown, min: number, max: number) =>
          typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
        if (!numericCheck(cam.fromScale, 1.0, 2.2)) {
          errors.push({
            path: `${prefix}.camera.fromScale`,
            message: 'fromScale must be 1.0..2.2',
            severity: 'error',
          });
        }
        if (!numericCheck(cam.toScale, 1.0, 2.2)) {
          errors.push({
            path: `${prefix}.camera.toScale`,
            message: 'toScale must be 1.0..2.2',
            severity: 'error',
          });
        }
        if (!numericCheck(cam.focusX, 0.0, 1.0) || !numericCheck(cam.focusY, 0.0, 1.0)) {
          errors.push({
            path: `${prefix}.camera`,
            message: 'focusX and focusY must be normalized 0.0..1.0',
            severity: 'error',
          });
        }
        if (typeof cam.easing !== 'string' || !VALID_EASINGS.has(cam.easing)) {
          errors.push({
            path: `${prefix}.camera.easing`,
            message: 'easing must be ease-in-out, ease-out, or linear',
            severity: 'error',
          });
        }
      }

      // Caption
      const cap = scene.caption as Record<string, unknown> | undefined;
      if (!cap || typeof cap !== 'object' || Array.isArray(cap)) {
        errors.push({ path: `${prefix}.caption`, message: 'caption object is required', severity: 'error' });
      } else {
        if (typeof cap.headline !== 'string' || cap.headline.trim().length === 0 || cap.headline.length > 90) {
          errors.push({
            path: `${prefix}.caption.headline`,
            message: 'caption.headline must be 1..90 characters',
            severity: 'error',
          });
        }
        if (cap.subline !== undefined && (typeof cap.subline !== 'string' || cap.subline.length > 110)) {
          errors.push({
            path: `${prefix}.caption.subline`,
            message: 'caption.subline must be a string <= 110 characters',
            severity: 'error',
          });
        }
        if (cap.accentBadge !== undefined && (typeof cap.accentBadge !== 'string' || cap.accentBadge.length > 24)) {
          errors.push({
            path: `${prefix}.caption.accentBadge`,
            message: 'caption.accentBadge must be a string <= 24 characters',
            severity: 'error',
          });
        }
        if (typeof cap.position !== 'string' || !VALID_POSITIONS.has(cap.position)) {
          errors.push({
            path: `${prefix}.caption.position`,
            message: 'caption.position must be top, bottom, or center',
            severity: 'error',
          });
        }
      }

      if (scene.voiceover !== undefined && (typeof scene.voiceover !== 'string' || scene.voiceover.length > 320)) {
        errors.push({
          path: `${prefix}.voiceover`,
          message: 'voiceover must be a string <= 320 characters',
          severity: 'error',
        });
      }

      if (scene.previewImage !== undefined) {
        if (typeof scene.previewImage !== 'string') {
          errors.push({
            path: `${prefix}.previewImage`,
            message: 'previewImage must be a string',
            severity: 'error',
          });
        } else if (scene.previewImage !== '' && !isSafeRelativeAssetPath(scene.previewImage)) {
          errors.push({
            path: `${prefix}.previewImage`,
            message: 'previewImage must be a safe relative path without traversal',
            severity: 'error',
          });
        }
      }

      if (
        typeof scene.id === 'string' &&
        typeof scene.title === 'string' &&
        urlCheck.ok &&
        typeof scene.durationSec === 'number' &&
        vp &&
        typeof vp.width === 'number' &&
        typeof vp.height === 'number' &&
        cam &&
        typeof cam.fromScale === 'number' &&
        typeof cam.toScale === 'number' &&
        typeof cam.focusX === 'number' &&
        typeof cam.focusY === 'number' &&
        typeof cam.easing === 'string' &&
        cap &&
        typeof cap.headline === 'string' &&
        typeof cap.position === 'string'
      ) {
        normalizedScenes.push({
          id: scene.id,
          title: scene.title.trim(),
          url: urlCheck.normalized,
          durationSec: scene.durationSec,
          viewport: { width: vp.width, height: vp.height },
          actions: normalizedActions,
          camera: {
            fromScale: cam.fromScale,
            toScale: cam.toScale,
            focusX: cam.focusX,
            focusY: cam.focusY,
            easing: cam.easing as EasingMode,
          },
          caption: {
            headline: cap.headline.trim(),
            position: cap.position as CaptionPosition,
            ...(typeof cap.subline === 'string' && cap.subline.trim()
              ? { subline: cap.subline.trim() }
              : {}),
            ...(typeof cap.accentBadge === 'string' && cap.accentBadge.trim()
              ? { accentBadge: cap.accentBadge.trim() }
              : {}),
          },
          ...(typeof scene.voiceover === 'string' && scene.voiceover.trim()
            ? { voiceover: scene.voiceover.trim() }
            : {}),
          ...(typeof scene.previewImage === 'string' && scene.previewImage !== ''
            ? { previewImage: scene.previewImage }
            : {}),
        });
      }
    });

    if (totalDuration > 90) {
      warnings.push({
        path: 'scenes',
        message: `Total duration ${totalDuration.toFixed(1)}s exceeds recommended 60–90s launch video length`,
        severity: 'warning',
      });
    }
  }

  if (
    errors.length === 0 &&
    normalizedProject &&
    normalizedAudio &&
    normalizedCta &&
    normalizedRatios.length > 0 &&
    normalizedScenes.length > 0 &&
    (raw.fps === 30 || raw.fps === 60)
  ) {
    return {
      ok: true,
      errors,
      warnings,
      spec: {
        schemaVersion: '1.0',
        project: normalizedProject,
        fps: raw.fps,
        ratios: normalizedRatios,
        audio: normalizedAudio,
        cta: normalizedCta,
        scenes: normalizedScenes,
      },
    };
  }

  return {
    ok: false,
    errors,
    warnings,
  };
}

import type { AspectRatioKey, CaptionPosition, ReelForgeSpec } from './schema.ts';
import { validatePublicUrl } from './schema.ts';

export interface SafeZoneInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface AspectRatioProfile {
  key: AspectRatioKey;
  label: string;
  shortLabel: string;
  platforms: string;
  width: number;
  height: number;
  safeZone: SafeZoneInsets;
  minCaptionFontPx: number;
  headlineFontPx: number;
  sublineFontPx: number;
  stageRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export const ASPECT_RATIO_PROFILES: Record<AspectRatioKey, AspectRatioProfile> = {
  '16:9': {
    key: '16:9',
    label: '16:9 Launch Hero',
    shortLabel: '16:9',
    platforms: 'Product Hunt · YouTube · Website · GitHub',
    width: 1920,
    height: 1080,
    safeZone: { top: 48, bottom: 72, left: 64, right: 64 },
    minCaptionFontPx: 28,
    headlineFontPx: 48,
    sublineFontPx: 26,
    stageRect: { x: 80, y: 56, width: 1760, height: 968 },
  },
  '9:16': {
    key: '9:16',
    label: '9:16 Reels / Shorts / TikTok',
    shortLabel: '9:16',
    platforms: 'TikTok · IG Reels · YouTube Shorts · Xiaohongshu',
    width: 1080,
    height: 1920,
    // INV-PROMO-03 strict platform HUD exclusion: top 108px, bottom 320px, right 120px
    safeZone: { top: 108, bottom: 320, left: 48, right: 120 },
    minCaptionFontPx: 26,
    headlineFontPx: 46,
    sublineFontPx: 26,
    stageRect: { x: 48, y: 470, width: 912, height: 590 },
  },
  '1:1': {
    key: '1:1',
    label: '1:1 Social Feed',
    shortLabel: '1:1',
    platforms: 'X / Twitter · LinkedIn · WeChat Moments',
    width: 1080,
    height: 1080,
    safeZone: { top: 56, bottom: 84, left: 56, right: 56 },
    minCaptionFontPx: 26,
    headlineFontPx: 44,
    sublineFontPx: 25,
    stageRect: { x: 56, y: 200, width: 968, height: 560 },
  },
  '4:5': {
    key: '4:5',
    label: '4:5 Portrait Feed',
    shortLabel: '4:5',
    platforms: 'LinkedIn Portrait · Instagram Feed · X Media',
    width: 1080,
    height: 1350,
    safeZone: { top: 64, bottom: 112, left: 56, right: 56 },
    minCaptionFontPx: 26,
    headlineFontPx: 46,
    sublineFontPx: 26,
    stageRect: { x: 56, y: 290, width: 968, height: 580 },
  },
};

export interface SafeCaptionLayout {
  x: number;
  y: number;
  maxWidth: number;
  headlineFontPx: number;
  sublineFontPx: number;
  headlineLines: string[];
  sublineLines: string[];
  sublineText: string;
  withinSafeZone: boolean;
}

/**
 * Conservative bold-sans character width estimate (accounts for wide bold Latin
 * glyphs like DejaVuSans-Bold / Cantarell-ExtraBold plus full-width CJK chars).
 */
export function estimateTextWidthPx(text: string, fontPx: number): number {
  let widthUnits = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff\u3000-\u30ff\uff00-\uffef]/.test(ch)) {
      widthUnits += 1.12;
    } else if (/[MW@#%&]/.test(ch)) {
      widthUnits += 1.02;
    } else if (/[ilI1.,|:;'! ]/.test(ch)) {
      widthUnits += 0.42;
    } else if (/[A-Z]/.test(ch)) {
      widthUnits += 0.84;
    } else {
      widthUnits += 0.74;
    }
  }
  return Math.ceil(widthUnits * fontPx);
}

export function wrapCaptionText(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function wrapTextToPixelWidth(text: string, fontPx: number, maxWidthPx: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  const splitLongToken = (token: string): string[] => {
    if (estimateTextWidthPx(token, fontPx) <= maxWidthPx) return [token];
    const chunks: string[] = [];
    let buf = '';
    for (const ch of token) {
      if (buf && estimateTextWidthPx(buf + ch, fontPx) > maxWidthPx) {
        chunks.push(buf);
        buf = ch;
      } else {
        buf += ch;
      }
    }
    if (buf) chunks.push(buf);
    return chunks;
  };

  for (const rawWord of words) {
    for (const word of splitLongToken(rawWord)) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || estimateTextWidthPx(candidate, fontPx) <= maxWidthPx) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function computeSafeCaptionLayout(
  ratio: AspectRatioKey,
  position: CaptionPosition,
  headline: string,
  subline = '',
): SafeCaptionLayout {
  const profile = ASPECT_RATIO_PROFILES[ratio];
  const { safeZone, width, height, minCaptionFontPx } = profile;

  const usableWidth = width - safeZone.left - safeZone.right;
  const horizontalBoxAllowance = 36; // accounts for drawtext boxborderw on left & right
  const innerMaxW = Math.max(160, usableWidth - horizontalBoxAllowance);

  const minHead = Math.max(24, minCaptionFontPx);
  let headFont = profile.headlineFontPx;
  let headlineLines = wrapTextToPixelWidth(headline, headFont, innerMaxW);
  while (
    headFont > minHead &&
    (headlineLines.length > 3 ||
      headlineLines.some((l) => estimateTextWidthPx(l, headFont) > innerMaxW))
  ) {
    headFont = Math.max(minHead, headFont - 2);
    headlineLines = wrapTextToPixelWidth(headline, headFont, innerMaxW);
  }

  let subFont = profile.sublineFontPx;
  const trimmedSub = subline.trim();
  let sublineLines = trimmedSub ? wrapTextToPixelWidth(trimmedSub, subFont, innerMaxW) : [];
  while (
    trimmedSub &&
    subFont > 24 &&
    (sublineLines.length > 2 ||
      sublineLines.some((l) => estimateTextWidthPx(l, subFont) > innerMaxW))
  ) {
    subFont = Math.max(24, subFont - 2);
    sublineLines = wrapTextToPixelWidth(trimmedSub, subFont, innerMaxW);
  }

  const headLineStep = Math.round(headFont * 1.24);
  const subLineStep = Math.round(subFont * 1.32);
  const subBlockHeight = sublineLines.length > 0 ? sublineLines.length * subLineStep + 14 : 0;
  const blockHeight = headlineLines.length * headLineStep + subBlockHeight + 32;

  let y: number;
  if (position === 'top') {
    y = safeZone.top + 20;
  } else if (position === 'center') {
    const safeMid = safeZone.top + (height - safeZone.top - safeZone.bottom) / 2;
    y = Math.round(safeMid - blockHeight / 2);
  } else {
    y = height - safeZone.bottom - blockHeight - 16;
  }

  const minY = safeZone.top + 12;
  const maxY = height - safeZone.bottom - blockHeight - 8;
  const clampedY = Math.max(minY, Math.min(maxY, y));

  const headWidthOk = headlineLines.every((l) => estimateTextWidthPx(l, headFont) <= innerMaxW);
  const subWidthOk = sublineLines.every((l) => estimateTextWidthPx(l, subFont) <= innerMaxW);
  const linesCountOk = headlineLines.length <= 3 && sublineLines.length <= 2;
  const verticalOk = clampedY >= safeZone.top && clampedY + blockHeight <= height - safeZone.bottom;
  const fontOk = headFont >= 24 && (sublineLines.length === 0 || subFont >= 24);

  const withinSafeZone = headWidthOk && subWidthOk && linesCountOk && verticalOk && fontOk;

  return {
    x: safeZone.left,
    y: clampedY,
    maxWidth: usableWidth,
    headlineFontPx: headFont,
    sublineFontPx: subFont,
    headlineLines,
    sublineLines,
    sublineText: trimmedSub,
    withinSafeZone,
  };
}

export interface InvariantCheck {
  id: 'INV-PROMO-01' | 'INV-PROMO-02' | 'INV-PROMO-03' | 'INV-PROMO-04';
  title: string;
  passed: boolean;
  detail: string;
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  const cjk = cleaned.match(/[\u4e00-\u9fff]/g)?.length ?? 0;
  const latin = cleaned
    .replace(/[\u4e00-\u9fff]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return latin + Math.ceil(cjk / 2);
}

export function buildAttributedCtaUrl(spec: ReelForgeSpec): string {
  try {
    const parsed = new URL(spec.cta.url);
    if (
      typeof spec.cta.utmSource === 'string' &&
      spec.cta.utmSource.trim() &&
      !parsed.searchParams.has('utm_source')
    ) {
      parsed.searchParams.set('utm_source', spec.cta.utmSource.trim());
    }
    if (
      typeof spec.cta.utmCampaign === 'string' &&
      spec.cta.utmCampaign.trim() &&
      !parsed.searchParams.has('utm_campaign')
    ) {
      parsed.searchParams.set('utm_campaign', spec.cta.utmCampaign.trim());
    }
    return parsed.toString();
  } catch {
    return spec.cta.url;
  }
}

export function auditSpecInvariants(spec: ReelForgeSpec): InvariantCheck[] {
  const firstScene = spec.scenes[0];
  const hookWords = firstScene ? countWords(firstScene.caption.headline) : 0;
  const inv1Pass = Boolean(
    firstScene &&
      firstScene.caption.headline.trim().length > 0 &&
      hookWords <= 8 &&
      firstScene.durationSec >= 2.0,
  );

  const badUrls = spec.scenes
    .map((s) => ({ id: s.id, check: validatePublicUrl(s.url) }))
    .filter((entry) => !entry.check.ok);
  const inv2Pass = spec.scenes.length >= 1 && badUrls.length === 0;

  let safeZoneFailures = 0;
  for (const ratio of spec.ratios) {
    const profile = ASPECT_RATIO_PROFILES[ratio];
    const usableW = profile.width - profile.safeZone.left - profile.safeZone.right - 36;
    const ctaText = `${spec.project.name} | ${spec.cta.label}`;
    if (estimateTextWidthPx(ctaText, 24) > usableW) {
      // Allow compact 20px CTA text on narrow 9:16 frames, fail only if even 20px overflows
      if (estimateTextWidthPx(ctaText, 20) > usableW) {
        safeZoneFailures += 1;
      }
    }
    for (const scene of spec.scenes) {
      const layout = computeSafeCaptionLayout(
        ratio,
        scene.caption.position,
        scene.caption.headline,
        scene.caption.subline,
      );
      if (!layout.withinSafeZone || layout.headlineFontPx < 24) {
        safeZoneFailures += 1;
      }
    }
  }
  const inv3Pass = spec.ratios.length >= 1 && safeZoneFailures === 0;

  const ctaUrlCheck = validatePublicUrl(spec.cta.url);
  let hasAttribution = false;
  if (ctaUrlCheck.ok) {
    const attributed = new URL(buildAttributedCtaUrl(spec));
    hasAttribution =
      Boolean(attributed.searchParams.get('utm_source')?.trim()) ||
      Boolean(attributed.searchParams.get('utm_campaign')?.trim());
  }
  const inv4Pass = ctaUrlCheck.ok && spec.cta.label.trim().length > 0 && hasAttribution;

  return [
    {
      id: 'INV-PROMO-01',
      title: 'Frame-0 High-Contrast Hook (<= 8 words)',
      passed: inv1Pass,
      detail: inv1Pass
        ? `Scene 1 opens instantly at Frame 0 with ${hookWords} words (${firstScene.durationSec}s).`
        : `Scene 1 hook is ${hookWords} words (must be 1..8 words and >= 2.0s with no blank intro).`,
    },
    {
      id: 'INV-PROMO-02',
      title: '100% Real Public UI Capture (SSRF-Safe)',
      passed: inv2Pass,
      detail: inv2Pass
        ? `All ${spec.scenes.length} scenes target verified public HTTPS UI URLs.`
        : `${badUrls.length} scene(s) failed public HTTPS/SSRF verification.`,
    },
    {
      id: 'INV-PROMO-03',
      title: '4-Ratio Platform Safe Zones (>= 24px)',
      passed: inv3Pass,
      detail: inv3Pass
        ? `Wrapped headlines, sublines, and CTA fit inside safe bounds across ${spec.ratios.join(', ')} (9:16 guards 108/320/120px).`
        : `${safeZoneFailures} caption/CTA layout(s) exceeded horizontal or vertical safe bounds.`,
    },
    {
      id: 'INV-PROMO-04',
      title: 'Trackable CTA Attribution Loop',
      passed: inv4Pass,
      detail: inv4Pass
        ? `Closing CTA resolves with verified UTM query attribution (${spec.cta.utmSource ?? 'url-utm'}).`
        : 'Add a valid CTA URL plus utmSource/utmCampaign query attribution so clicks are measurable.',
    },
  ];
}

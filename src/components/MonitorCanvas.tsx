import { useEffect, useRef, useState } from 'react';
import {
  ASPECT_RATIO_PROFILES,
  computeSafeCaptionLayout,
  sampleTimelineAt,
} from '../engine/index.ts';
import type { AspectRatioKey, ReelForgeSpec } from '../engine/index.ts';

interface MonitorCanvasProps {
  spec: ReelForgeSpec;
  ratio: AspectRatioKey;
  timeSec: number;
  isPlaying: boolean;
  showSafeZones: boolean;
}

function getThemeBg(theme: ReelForgeSpec['project']['theme']): string {
  if (theme === 'studio-slate') return '#0F131A';
  if (theme === 'warm-editorial') return '#141210';
  return '#0B0C0E';
}

export function MonitorCanvas({
  spec,
  ratio,
  timeSec,
  isPlaying,
  showSafeZones,
}: MonitorCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());
  const [imageVersion, setImageVersion] = useState(0);

  // Preload active project's scene preview PNGs cleanly & prune unused entries
  useEffect(() => {
    let cancelled = false;
    const activeUrls = new Set(
      spec.scenes.map((s) => s.previewImage).filter((p): p is string => Boolean(p)),
    );

    // Prune images from previous presets so memory stays bounded
    for (const key of Array.from(imageCacheRef.current.keys())) {
      if (!activeUrls.has(key)) {
        imageCacheRef.current.delete(key);
      }
    }

    const activeLoaders: HTMLImageElement[] = [];
    for (const src of activeUrls) {
      if (imageCacheRef.current.has(src) || inFlightRef.current.has(src)) continue;
      inFlightRef.current.add(src);
      const img = new Image();
      activeLoaders.push(img);
      img.onload = () => {
        inFlightRef.current.delete(src);
        if (!cancelled) {
          imageCacheRef.current.set(src, img);
          setImageVersion((v) => v + 1);
        }
      };
      img.onerror = () => {
        inFlightRef.current.delete(src);
      };
      img.src = src;
    }

    return () => {
      cancelled = true;
      for (const img of activeLoaders) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [spec.scenes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || spec.scenes.length === 0) return;

    const profile = ASPECT_RATIO_PROFILES[ratio];
    const renderScale = 0.5;
    const cw = Math.round(profile.width * renderScale);
    const ch = Math.round(profile.height * renderScale);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sample = sampleTimelineAt(spec, timeSec, { isPlaying });
    const scene = sample.scene;
    const bg = getThemeBg(spec.project.theme);

    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    // Stage viewport + smooth zoom camera
    const st = profile.stageRect;
    const sx = Math.round(st.x * renderScale);
    const sy = Math.round(st.y * renderScale);
    const sw = Math.round(st.width * renderScale);
    const sh = Math.round(st.height * renderScale);

    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sw, sh);
    ctx.clip();

    const img = scene.previewImage ? imageCacheRef.current.get(scene.previewImage) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      const fitScale = Math.min(sw / img.naturalWidth, sh / img.naturalHeight);
      const baseW = img.naturalWidth * fitScale;
      const baseH = img.naturalHeight * fitScale;
      const zoomedW = baseW * sample.camera.scale;
      const zoomedH = baseH * sample.camera.scale;

      const offsetX = sx + sw / 2 - zoomedW * sample.camera.focusX;
      const offsetY = sy + sh / 2 - zoomedH * sample.camera.focusY;
      const minX = sx + sw - zoomedW;
      const minY = sy + sh - zoomedH;
      const clampedX =
        zoomedW > sw ? Math.max(minX, Math.min(sx, offsetX)) : sx + (sw - zoomedW) / 2;
      const clampedY =
        zoomedH > sh ? Math.max(minY, Math.min(sy, offsetY)) : sy + (sh - zoomedH) / 2;

      ctx.fillStyle = '#07080A';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.drawImage(img, clampedX, clampedY, zoomedW, zoomedH);
    } else {
      ctx.fillStyle = '#12151C';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#1A1E27';
      ctx.fillRect(sx, sy, sw, 32);
      ctx.fillStyle = '#969DA9';
      ctx.font = '500 11px ui-monospace, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(scene.url, sx + 14, sy + 16, sw - 28);

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = sx + 40; gx < sx + sw; gx += 64) {
        ctx.beginPath();
        ctx.moveTo(gx, sy + 32);
        ctx.lineTo(gx, sy + sh);
        ctx.stroke();
      }
      ctx.fillStyle = '#F3F1EC';
      ctx.font = '600 18px Inter, -apple-system, sans-serif';
      ctx.fillText(scene.title, sx + 24, sy + 72, sw - 48);
      ctx.fillStyle = '#969DA9';
      ctx.font = '400 13px Inter, -apple-system, sans-serif';
      ctx.fillText(
        `Playwright ${scene.viewport.width}x${scene.viewport.height} · ${scene.actions.length} actions · Zoom ${sample.camera.scale.toFixed(2)}x`,
        sx + 24,
        sy + 102,
        sw - 48,
      );
    }

    if (showSafeZones) {
      const fxPx = sx + sw * sample.camera.focusX;
      const fyPx = sy + sh * sample.camera.focusY;
      ctx.strokeStyle = spec.project.accentColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(fxPx, fyPx, 10, 0, Math.PI * 2);
      ctx.moveTo(fxPx - 16, fyPx);
      ctx.lineTo(fxPx + 16, fyPx);
      ctx.moveTo(fxPx, fyPx - 16);
      ctx.lineTo(fxPx, fyPx + 16);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);

    // Top progress accent rule
    const progressW = Math.max(
      12,
      Math.round(cw * (sample.timeSec / Math.max(0.1, sample.totalDurationSec))),
    );
    ctx.fillStyle = spec.project.accentColor;
    ctx.fillRect(0, 0, progressW, 4);

    // Safe-zone wrapped kinetic captions (identical layout to FFmpeg engine)
    const layout = computeSafeCaptionLayout(
      ratio,
      scene.caption.position,
      scene.caption.headline,
      scene.caption.subline,
    );
    const headPx = Math.max(12, Math.round(layout.headlineFontPx * renderScale));
    const subPx = Math.max(11, Math.round(layout.sublineFontPx * renderScale));
    const headStep = Math.round(headPx * 1.24);
    const subStep = Math.round(subPx * 1.32);
    const capY = Math.round(layout.y * renderScale);
    const capLeft = Math.round(layout.x * renderScale);
    const capMaxW = Math.round(layout.maxWidth * renderScale);

    ctx.save();
    ctx.globalAlpha = sample.captionOpacity;
    ctx.textBaseline = 'top';
    const alignCenter = ratio === '16:9';
    ctx.textAlign = alignCenter ? 'center' : 'left';
    const anchorX = alignCenter ? cw / 2 : capLeft;

    layout.headlineLines.forEach((line, lIdx) => {
      ctx.font = `700 ${headPx}px Inter, -apple-system, sans-serif`;
      const metrics = ctx.measureText(line);
      const boxW = Math.min(capMaxW, metrics.width + 18);
      const boxH = headPx + 10;
      const drawY = capY + lIdx * headStep;
      const boxX = alignCenter ? anchorX - boxW / 2 : anchorX - 6;

      ctx.fillStyle = 'rgba(11, 12, 14, 0.88)';
      ctx.fillRect(boxX, drawY - 4, boxW, boxH);
      ctx.fillStyle = '#F3F1EC';
      ctx.fillText(line, anchorX, drawY + 1, capMaxW);
    });

    const subBaseY = capY + layout.headlineLines.length * headStep + 6;
    layout.sublineLines.forEach((subLine, sIdx) => {
      ctx.font = `500 ${subPx}px Inter, -apple-system, sans-serif`;
      const metrics = ctx.measureText(subLine);
      const boxW = Math.min(capMaxW, metrics.width + 16);
      const subY = subBaseY + sIdx * subStep;
      const boxX = alignCenter ? anchorX - boxW / 2 : anchorX - 6;

      ctx.fillStyle = 'rgba(11, 12, 14, 0.82)';
      ctx.fillRect(boxX, subY - 3, boxW, subPx + 8);
      ctx.fillStyle = '#B8BFCC';
      ctx.fillText(subLine, anchorX, subY + 1, capMaxW);
    });

    // Closing CTA pill on final scene
    if (sample.sceneIndex === spec.scenes.length - 1 && spec.cta.label.trim()) {
      const ctaText = `${spec.project.name} | ${spec.cta.label}`;
      ctx.font = '700 11px Inter, -apple-system, sans-serif';
      const tw = Math.min(capMaxW, ctx.measureText(ctaText).width + 20);
      const ctaY = Math.round((profile.safeZone.top + 14) * renderScale);
      const ctaX = alignCenter ? cw / 2 - tw / 2 : capLeft;
      ctx.textAlign = alignCenter ? 'center' : 'left';
      ctx.fillStyle = spec.project.accentColor;
      ctx.fillRect(ctaX, ctaY, tw, 24);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(ctaText, alignCenter ? cw / 2 : capLeft + 8, ctaY + 6, tw - 12);
    }
    ctx.restore();

    if (showSafeZones) {
      const sz = profile.safeZone;
      const topH = Math.round(sz.top * renderScale);
      const botH = Math.round(sz.bottom * renderScale);
      const leftW = Math.round(sz.left * renderScale);
      const rightW = Math.round(sz.right * renderScale);

      ctx.fillStyle = 'rgba(240, 90, 40, 0.16)';
      ctx.fillRect(0, 0, cw, topH);
      ctx.fillRect(0, ch - botH, cw, botH);
      ctx.fillRect(0, topH, leftW, ch - topH - botH);
      ctx.fillRect(cw - rightW, topH, rightW, ch - topH - botH);

      ctx.strokeStyle = 'rgba(240, 90, 40, 0.85)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.strokeRect(
        leftW + 0.5,
        topH + 0.5,
        cw - leftW - rightW - 1,
        ch - topH - botH - 1,
      );
      ctx.setLineDash([]);

      ctx.fillStyle = '#FFB399';
      ctx.font = '600 10px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`SAFE TOP ${sz.top}px`, leftW + 6, 4);
      ctx.fillText(
        `SAFE BOTTOM ${sz.bottom}px${ratio === '9:16' ? ' (Reels/TikTok HUD)' : ''}`,
        leftW + 6,
        ch - botH + 6,
      );
      if (ratio === '9:16') {
        ctx.fillText(`R ${sz.right}px`, cw - rightW + 4, topH + 8);
      }
    }

    ctx.restore();
  }, [spec, ratio, timeSec, isPlaying, showSafeZones, imageVersion]);

  return (
    <div className="rf-canvas-frame">
      <canvas
        ref={canvasRef}
        className="rf-canvas"
        aria-label={`ReelForge ${ratio} storyboard preview canvas`}
      />
    </div>
  );
}

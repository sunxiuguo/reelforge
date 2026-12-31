import type { EasingMode, ReelForgeSpec, SceneSpec } from './schema.ts';

export interface TimelineSegment {
  sceneIndex: number;
  scene: SceneSpec;
  startSec: number;
  endSec: number;
}

export interface TimelinePlan {
  totalDurationSec: number;
  segments: TimelineSegment[];
}

export interface CameraSample {
  scale: number;
  focusX: number;
  focusY: number;
}

export interface TimelineSample {
  timeSec: number;
  totalDurationSec: number;
  sceneIndex: number;
  scene: SceneSpec;
  localSec: number;
  progress: number;
  camera: CameraSample;
  captionOpacity: number;
  timecode: string;
}

/**
 * Matches FFmpeg zoompan easing curves identically so the interactive browser
 * Canvas preview and rendered MP4 frames share exact motion timing.
 */
export function easeProgress(t: number, easing: EasingMode): number {
  const clamped = Math.max(0, Math.min(1, t));
  if (easing === 'linear') return clamped;
  if (easing === 'ease-out') {
    return 1 - (1 - clamped) * (1 - clamped);
  }
  // Cosine ease-in-out (identical to FFmpeg 0.5 - 0.5*cos(PI*t))
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

export function buildTimeline(spec: ReelForgeSpec): TimelinePlan {
  let cursor = 0;
  const segments: TimelineSegment[] = spec.scenes.map((scene, sceneIndex) => {
    const startSec = cursor;
    const endSec = Number((cursor + scene.durationSec).toFixed(3));
    cursor = endSec;
    return { sceneIndex, scene, startSec, endSec };
  });
  return {
    totalDurationSec: Number(cursor.toFixed(3)),
    segments,
  };
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function sampleTimelineAt(
  spec: ReelForgeSpec,
  timeSec: number,
  options: { isPlaying?: boolean } = {},
): TimelineSample {
  const plan = buildTimeline(spec);
  if (plan.segments.length === 0) {
    throw new Error('Cannot sample timeline with zero scenes');
  }
  const clampedTime = Math.max(0, Math.min(plan.totalDurationSec, timeSec));
  let active = plan.segments[plan.segments.length - 1];
  for (const seg of plan.segments) {
    if (clampedTime < seg.endSec) {
      active = seg;
      break;
    }
  }

  const localSec = Math.max(0, clampedTime - active.startSec);
  const rawProgress = active.scene.durationSec > 0 ? localSec / active.scene.durationSec : 0;
  const eased = easeProgress(rawProgress, active.scene.camera.easing);

  const scale =
    active.scene.camera.fromScale +
    (active.scene.camera.toScale - active.scene.camera.fromScale) * eased;

  // INV-PROMO-01: Scene 0 is always opacity 1 at Frame 0.
  // When paused in the editor, keep captions at full opacity so every scene is legible immediately.
  const captionOpacity =
    !options.isPlaying || active.sceneIndex === 0 ? 1 : Math.min(1, localSec / 0.28);

  return {
    timeSec: clampedTime,
    totalDurationSec: plan.totalDurationSec,
    sceneIndex: active.sceneIndex,
    scene: active.scene,
    localSec,
    progress: Math.max(0, Math.min(1, rawProgress)),
    camera: {
      scale: Number(scale.toFixed(4)),
      focusX: active.scene.camera.focusX,
      focusY: active.scene.camera.focusY,
    },
    captionOpacity: Number(captionOpacity.toFixed(3)),
    timecode: formatTimecode(clampedTime),
  };
}

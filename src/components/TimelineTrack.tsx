import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { buildTimeline } from '../engine/index.ts';
import type { ReelForgeSpec } from '../engine/index.ts';

interface TimelineTrackProps {
  spec: ReelForgeSpec;
  selectedIndex: number;
  timeSec: number;
  onSelectScene: (index: number, seekToStart: boolean) => void;
  onAddScene: () => void;
  onMoveScene: (index: number, dir: -1 | 1) => void;
  onDeleteScene: (index: number) => void;
}

export function TimelineTrack({
  spec,
  selectedIndex,
  timeSec,
  onSelectScene,
  onAddScene,
  onMoveScene,
  onDeleteScene,
}: TimelineTrackProps) {
  const plan = buildTimeline(spec);
  const playheadPct =
    plan.totalDurationSec > 0
      ? Math.min(100, Math.max(0, (timeSec / plan.totalDurationSec) * 100))
      : 0;

  return (
    <div className="rf-timeline-panel">
      <div className="rf-timeline-head">
        <div className="rf-section-label tabular">
          Storyboard Track · {spec.scenes.length} scenes · {plan.totalDurationSec.toFixed(1)}s total
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="rf-btn"
            aria-label="Move selected scene left"
            disabled={selectedIndex <= 0}
            onClick={() => onMoveScene(selectedIndex, -1)}
          >
            <ArrowLeft size={13} />
          </button>
          <button
            type="button"
            className="rf-btn"
            aria-label="Move selected scene right"
            disabled={selectedIndex >= spec.scenes.length - 1}
            onClick={() => onMoveScene(selectedIndex, 1)}
          >
            <ArrowRight size={13} />
          </button>
          <button
            type="button"
            className="rf-btn"
            aria-label="Delete selected scene"
            disabled={spec.scenes.length <= 1}
            onClick={() => onDeleteScene(selectedIndex)}
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className="rf-btn"
            disabled={spec.scenes.length >= 12}
            onClick={onAddScene}
          >
            <Plus size={13} />
            Add Scene
          </button>
        </div>
      </div>

      <div className="rf-timeline-track">
        <div className="rf-playhead" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
        {plan.segments.map((seg) => {
          const weight = Math.max(1, seg.scene.durationSec);
          const isSelected = seg.sceneIndex === selectedIndex;
          return (
            <button
              key={seg.scene.id}
              type="button"
              className="rf-scene-clip"
              data-selected={isSelected ? 'true' : 'false'}
              style={{ flex: `${weight} 1 0%` }}
              onClick={() => onSelectScene(seg.sceneIndex, true)}
            >
              <div className="rf-clip-top">
                <span className="rf-clip-title">
                  {seg.sceneIndex + 1}. {seg.scene.title}
                </span>
                <span className="rf-clip-dur tabular">{seg.scene.durationSec.toFixed(1)}s</span>
              </div>
              <div className="rf-clip-sub">{seg.scene.caption.headline}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

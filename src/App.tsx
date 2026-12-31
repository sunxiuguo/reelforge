import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Github,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  ASPECT_RATIO_PROFILES,
  STORYBOARD_PRESETS,
  auditSpecInvariants,
  buildTimeline,
  formatTimecode,
  sampleTimelineAt,
} from './engine/index.ts';
import type { AspectRatioKey, ReelForgeSpec, SceneSpec } from './engine/index.ts';
import { DogfoodShowcase } from './components/DogfoodShowcase.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { MonitorCanvas } from './components/MonitorCanvas.tsx';
import { SprintPricing } from './components/SprintPricing.tsx';
import { TimelineTrack } from './components/TimelineTrack.tsx';

const ALL_RATIOS: AspectRatioKey[] = ['16:9', '9:16', '1:1', '4:5'];

function cloneSpec(spec: ReelForgeSpec): ReelForgeSpec {
  return JSON.parse(JSON.stringify(spec)) as ReelForgeSpec;
}

function allocateUniqueSceneId(existingScenes: SceneSpec[]): string {
  const used = new Set(existingScenes.map((s) => s.id));
  let counter = existingScenes.length + 1;
  while (used.has(`scene-${counter}`)) {
    counter += 1;
  }
  return `scene-${counter}`;
}

export function App() {
  const [presetId, setPresetId] = useState<string>(STORYBOARD_PRESETS[0].id);
  const [spec, setSpec] = useState<ReelForgeSpec>(() => cloneSpec(STORYBOARD_PRESETS[0].spec));
  const [ratio, setRatio] = useState<AspectRatioKey>('16:9');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [inspectorTab, setInspectorTab] = useState<'scene' | 'export' | 'invariants'>('scene');
  const [showSafeZones, setShowSafeZones] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [toast, setToast] = useState<string | null>(null);

  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  const timeline = useMemo(() => buildTimeline(spec), [spec]);
  const invariants = useMemo(() => auditSpecInvariants(spec), [spec]);
  const passedInvariants = invariants.filter((i) => i.passed).length;
  const activeSample = useMemo(
    () => sampleTimelineAt(spec, Math.min(timeSec, timeline.totalDurationSec), { isPlaying }),
    [spec, timeSec, timeline.totalDurationSec, isPlaying],
  );

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Real requestAnimationFrame playback loop
  useEffect(() => {
    if (!isPlaying) {
      lastTsRef.current = null;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      return;
    }

    const tick = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const dt = (ts - lastTsRef.current) / 1000;
      lastTsRef.current = ts;

      setTimeSec((prev) => {
        const next = prev + dt;
        if (next >= timeline.totalDurationSec) {
          return 0;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, timeline.totalDurationSec]);

  useEffect(() => {
    if (isPlaying && activeSample.sceneIndex !== selectedIndex) {
      setSelectedIndex(activeSample.sceneIndex);
    }
  }, [isPlaying, activeSample.sceneIndex, selectedIndex]);

  const handleSelectPreset = (nextId: string) => {
    const found = STORYBOARD_PRESETS.find((p) => p.id === nextId);
    if (!found) return;
    setIsPlaying(false);
    setPresetId(found.id);
    setSpec(cloneSpec(found.spec));
    setSelectedIndex(0);
    setTimeSec(0);
    notify(`Loaded preset: ${found.label}`);
  };

  const handleSelectScene = (index: number, seekToStart: boolean) => {
    setSelectedIndex(index);
    if (seekToStart && timeline.segments[index]) {
      setTimeSec(timeline.segments[index].startSec);
    }
  };

  const handleUpdateScene = (index: number, patch: Partial<SceneSpec>) => {
    setSpec((prev) => {
      const nextScenes = prev.scenes.map((s, idx) => (idx === index ? { ...s, ...patch } : s));
      return { ...prev, scenes: nextScenes };
    });
  };

  const handleAddScene = () => {
    if (spec.scenes.length >= 12) return;
    const base = spec.scenes[selectedIndex] ?? spec.scenes[0];
    const nextId = allocateUniqueSceneId(spec.scenes);
    const nextNum = spec.scenes.length + 1;
    const newScene: SceneSpec = {
      id: nextId,
      title: `Feature Spotlight ${nextNum}`,
      url: base.url,
      durationSec: 3.5,
      viewport: { width: 1440, height: 900 },
      actions: [{ type: 'wait', ms: 600 }],
      camera: {
        fromScale: 1.0,
        toScale: 1.18,
        focusX: 0.5,
        focusY: 0.5,
        easing: 'ease-in-out',
      },
      caption: {
        headline: 'Highlight Your Core Workflow Step',
        subline: 'Real UI state captured deterministically via Playwright',
        position: 'bottom',
      },
      voiceover: 'Showcase your core product interaction with crisp camera focus.',
    };
    const nextIndex = spec.scenes.length;
    setSpec((prev) => ({ ...prev, scenes: [...prev.scenes, newScene] }));
    setSelectedIndex(nextIndex);
    setTimeSec(timeline.totalDurationSec);
    setIsPlaying(false);
    notify(`Added Scene ${nextIndex + 1} (${nextId})`);
  };

  const handleMoveScene = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= spec.scenes.length) return;
    const copy = [...spec.scenes];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    const nextSpec = { ...spec, scenes: copy };
    const nextPlan = buildTimeline(nextSpec);
    setSpec(nextSpec);
    setSelectedIndex(target);
    setTimeSec(nextPlan.segments[target]?.startSec ?? 0);
    setIsPlaying(false);
  };

  const handleDeleteScene = (index: number) => {
    if (spec.scenes.length <= 1) return;
    const nextScenes = spec.scenes.filter((_, idx) => idx !== index);
    const nextIdx = Math.max(0, Math.min(index, nextScenes.length - 1));
    const nextSpec = { ...spec, scenes: nextScenes };
    const nextPlan = buildTimeline(nextSpec);
    setSpec(nextSpec);
    setSelectedIndex(nextIdx);
    setTimeSec(nextPlan.segments[nextIdx]?.startSec ?? 0);
    setIsPlaying(false);
  };

  const activeProfile = ASPECT_RATIO_PROFILES[ratio];

  return (
    <div className="rf-shell">
      <header className="rf-topbar">
        <div className="rf-topbar-left">
          <a href="#top" className="rf-brand">
            <span className="rf-brand-mark" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="#F3F1EC" strokeWidth="1.4" />
                <polygon points="6.5,5.5 11.5,8 6.5,10.5" fill="#F05A28" />
              </svg>
            </span>
            <span>ReelForge</span>
          </a>

          <span className="rf-divider" />

          <select
            aria-label="Select storyboard preset"
            className="rf-select"
            value={presetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
          >
            {STORYBOARD_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <nav className="rf-topbar-center" aria-label="Target aspect ratio">
          <div className="rf-segmented">
            {ALL_RATIOS.map((r) => (
              <button
                key={r}
                type="button"
                className="rf-seg-btn tabular"
                data-active={ratio === r ? 'true' : 'false'}
                onClick={() => setRatio(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </nav>

        <div className="rf-topbar-right">
          <a href="#dogfood-demos" className="rf-btn rf-btn-ghost">
            Live Demos
          </a>
          <a
            href="https://github.com/sunxiuguo/reelforge"
            target="_blank"
            rel="noreferrer"
            className="rf-btn"
          >
            <Github size={14} />
            GitHub
          </a>
          <a href="#launch-sprint" className="rf-btn rf-btn-primary">
            <Sparkles size={14} />
            48h Sprint · $299
          </a>
        </div>
      </header>

      <main className="rf-workspace" id="top">
        <section className="rf-stage-col" aria-label="Preview monitor and timeline">
          <div className="rf-monitor-wrap">
            <div className="rf-monitor-header">
              <div className="rf-monitor-title">
                <h1>{spec.project.name} Storyboard Monitor</h1>
                <span className="rf-monitor-meta tabular">
                  {activeProfile.label} ({activeProfile.width}×{activeProfile.height} · {spec.fps}fps)
                </span>
              </div>
              <span className="rf-monitor-meta">{activeProfile.platforms}</span>
            </div>

            <MonitorCanvas
              spec={spec}
              ratio={ratio}
              timeSec={timeSec}
              isPlaying={isPlaying}
              showSafeZones={showSafeZones}
            />

            <div className="rf-transport">
              <div className="rf-transport-btns">
                <button
                  type="button"
                  className="rf-icon-btn"
                  aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  onClick={() => setIsPlaying((p) => !p)}
                >
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <button
                  type="button"
                  className="rf-icon-btn"
                  aria-label="Rewind to Frame 0"
                  onClick={() => {
                    setIsPlaying(false);
                    setTimeSec(0);
                    setSelectedIndex(0);
                  }}
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  className="rf-icon-btn"
                  data-active={showSafeZones ? 'true' : 'false'}
                  aria-label="Toggle platform safe zones"
                  title="Toggle safe-zone exclusion overlay"
                  onClick={() => setShowSafeZones((v) => !v)}
                >
                  <Eye size={14} />
                </button>
              </div>

              <input
                type="range"
                className="rf-scrubber"
                aria-label="Timeline playhead"
                min={0}
                max={timeline.totalDurationSec}
                step={0.05}
                value={Math.min(timeSec, timeline.totalDurationSec)}
                onChange={(e) => {
                  setIsPlaying(false);
                  const nextTime = Number(e.target.value);
                  setTimeSec(nextTime);
                  const sampled = sampleTimelineAt(spec, nextTime, { isPlaying: false });
                  setSelectedIndex(sampled.sceneIndex);
                }}
              />

              <div className="rf-timecode tabular">
                {formatTimecode(timeSec)} / {formatTimecode(timeline.totalDurationSec)}
              </div>

              <button
                type="button"
                className="rf-status-pill tabular"
                data-ok={passedInvariants === invariants.length ? 'true' : 'false'}
                onClick={() => setInspectorTab('invariants')}
              >
                {passedInvariants === invariants.length ? (
                  <CheckCircle2 size={14} />
                ) : (
                  <ShieldAlert size={14} />
                )}
                <span>
                  {passedInvariants}/{invariants.length} Pass
                </span>
              </button>
            </div>
          </div>

          <TimelineTrack
            spec={spec}
            selectedIndex={selectedIndex}
            timeSec={timeSec}
            onSelectScene={handleSelectScene}
            onAddScene={handleAddScene}
            onMoveScene={handleMoveScene}
            onDeleteScene={handleDeleteScene}
          />
        </section>

        <InspectorPanel
          spec={spec}
          ratio={ratio}
          selectedIndex={selectedIndex}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          onUpdateScene={handleUpdateScene}
          onImportSpec={(nextSpec) => {
            setSpec(nextSpec);
            setSelectedIndex(0);
            setTimeSec(0);
            setIsPlaying(false);
          }}
          onNotify={notify}
        />
      </main>

      <DogfoodShowcase />
      <SprintPricing />

      <footer className="rf-footer">
        <span>
          ReelForge · MIT Open-Source Declarative Launch Video Engine · Playwright + FFmpeg + Google
          Colab GPU
        </span>
        <div className="rf-footer-links">
          <a href="https://github.com/sunxiuguo/reelforge" target="_blank" rel="noreferrer">
            GitHub Repository
          </a>
          <a href="https://sunxiuguo.github.io/flowstage/" target="_blank" rel="noreferrer">
            FlowStage
          </a>
          <a href="https://sunxiuguo.github.io/keydock/" target="_blank" rel="noreferrer">
            KeyDock
          </a>
          <a href="https://afdian.com/a/neatjar" target="_blank" rel="noreferrer">
            爱发电 (CNY)
          </a>
          <a href="mailto:sunxg5512@gmail.com?subject=ReelForge%2048h%20Launch%20Video%20Sprint">
            sunxg5512@gmail.com
          </a>
        </div>
      </footer>

      {toast && (
        <div className="rf-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

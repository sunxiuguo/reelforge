import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileJson,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  auditSpecInvariants,
  buildFfmpegRenderPlan,
  countWords,
  formatShellPreview,
  generateColabNotebook,
  validatePublicUrl,
  validateSpec,
} from '../engine/index.ts';
import type {
  AspectRatioKey,
  BrowserAction,
  CaptionPosition,
  EasingMode,
  EncoderMode,
  ReelForgeSpec,
  SceneSpec,
} from '../engine/index.ts';

interface InspectorPanelProps {
  spec: ReelForgeSpec;
  ratio: AspectRatioKey;
  selectedIndex: number;
  activeTab: 'scene' | 'export' | 'invariants';
  onTabChange: (tab: 'scene' | 'export' | 'invariants') => void;
  onUpdateScene: (index: number, patch: Partial<SceneSpec>) => void;
  onImportSpec: (nextSpec: ReelForgeSpec) => void;
  onNotify: (msg: string) => void;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function InspectorPanel({
  spec,
  ratio,
  selectedIndex,
  activeTab,
  onTabChange,
  onUpdateScene,
  onImportSpec,
  onNotify,
}: InspectorPanelProps) {
  const [encoder, setEncoder] = useState<EncoderMode>('nvenc');
  const [importDraft, setImportDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const scene = spec.scenes[selectedIndex] ?? spec.scenes[0];
  const urlValidation = useMemo(() => validatePublicUrl(scene.url), [scene.url]);
  const specValidation = useMemo(() => validateSpec(spec), [spec]);
  const invariants = useMemo(() => auditSpecInvariants(spec), [spec]);
  const wordCount = countWords(scene.caption.headline);

  const ffmpegPreview = useMemo(() => {
    if (!specValidation.ok || !specValidation.spec) {
      return `# Fix spec validation error first:\n# ${specValidation.errors
        .map((e) => `${e.path}: ${e.message}`)
        .join('\n# ')}`;
    }
    try {
      const inputs = specValidation.spec.scenes.map((s, idx) => ({
        sceneId: s.id,
        imagePath: `assets/scene-${idx + 1}-${s.id}.png`,
      }));
      const plan = buildFfmpegRenderPlan(specValidation.spec, inputs, {
        ratio,
        encoder,
        fontPath: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        outputPath: `out/${specValidation.spec.project.slug}-${ratio.replace(':', 'x')}.mp4`,
      });
      return formatShellPreview(plan.executable, plan.args);
    } catch (err) {
      return `# Fix spec validation error first: ${(err as Error).message}`;
    }
  }, [specValidation, ratio, encoder]);

  const cliSnippet = `npx reelforge capture ${spec.project.slug}.reelforge.json --out assets\nnpx reelforge render ${spec.project.slug}.reelforge.json --assets assets --out out --ratios ${spec.ratios.join(',')} --gpu ${encoder} --gif`;

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`Copied ${label}`);
    } catch {
      onNotify(`Copy blocked by browser permissions`);
    }
  };

  const handleExportSpec = () => {
    const check = validateSpec(spec);
    if (!check.ok || !check.spec) {
      const summary = check.errors.map((e) => `${e.path}: ${e.message}`).join(' · ');
      setExportError(summary);
      onNotify('Fix spec errors before exporting');
      return;
    }
    setExportError(null);
    triggerDownload(
      `${check.spec.project.slug}.reelforge.json`,
      JSON.stringify(check.spec, null, 2),
      'application/json',
    );
    onNotify(`Downloaded ${check.spec.project.slug}.reelforge.json`);
  };

  const handleExportColab = () => {
    const check = validateSpec(spec);
    if (!check.ok || !check.spec) {
      const summary = check.errors.map((e) => `${e.path}: ${e.message}`).join(' · ');
      setExportError(summary);
      onNotify('Fix spec errors before exporting Colab notebook');
      return;
    }
    setExportError(null);
    const nb = generateColabNotebook(check.spec);
    triggerDownload(
      `${check.spec.project.slug}-reelforge-gpu.ipynb`,
      JSON.stringify(nb, null, 2),
      'application/x-ipynb+json',
    );
    onNotify(`Downloaded Colab GPU notebook (${check.spec.project.slug}-reelforge-gpu.ipynb)`);
  };

  const handleAddAction = () => {
    if (scene.actions.length >= 16) return;
    const nextActions: BrowserAction[] = [...scene.actions, { type: 'wait', ms: 600 }];
    onUpdateScene(selectedIndex, { actions: nextActions });
  };

  const handleChangeActionType = (aIdx: number, nextType: BrowserAction['type']) => {
    const next = [...scene.actions];
    if (nextType === 'wait') next[aIdx] = { type: 'wait', ms: 600 };
    else if (nextType === 'scroll') next[aIdx] = { type: 'scroll', y: 320 };
    else if (nextType === 'type') next[aIdx] = { type: 'type', selector: 'input', value: 'demo' };
    else next[aIdx] = { type: nextType, selector: 'button', text: '' };
    onUpdateScene(selectedIndex, { actions: next });
  };

  const handleRemoveAction = (aIdx: number) => {
    onUpdateScene(selectedIndex, {
      actions: scene.actions.filter((_, idx) => idx !== aIdx),
    });
  };

  const handleApplyImport = () => {
    setImportError(null);
    try {
      const parsed = JSON.parse(importDraft);
      const res = validateSpec(parsed);
      if (!res.ok || !res.spec) {
        setImportError(res.errors.map((e) => `${e.path}: ${e.message}`).join(' · '));
        return;
      }
      onImportSpec(res.spec);
      setImportDraft('');
      onNotify(`Loaded storyboard "${res.spec.project.name}"`);
      onTabChange('scene');
    } catch (err) {
      setImportError((err as Error).message);
    }
  };

  return (
    <aside className="rf-inspector-col" aria-label="Storyboard Inspector">
      <div className="rf-inspector-tabs">
        <div className="rf-segmented" style={{ width: '100%' }}>
          <button
            type="button"
            className="rf-seg-btn"
            data-active={activeTab === 'scene' ? 'true' : 'false'}
            onClick={() => onTabChange('scene')}
          >
            <SlidersHorizontal size={13} />
            Scene
          </button>
          <button
            type="button"
            className="rf-seg-btn"
            data-active={activeTab === 'export' ? 'true' : 'false'}
            onClick={() => onTabChange('export')}
          >
            <Cpu size={13} />
            Export &amp; GPU
          </button>
          <button
            type="button"
            className="rf-seg-btn"
            data-active={activeTab === 'invariants' ? 'true' : 'false'}
            onClick={() => onTabChange('invariants')}
          >
            <ShieldCheck size={13} />
            Invariants
          </button>
        </div>
      </div>

      <div className="rf-inspector-body">
        {activeTab === 'scene' && (
          <>
            <div className="rf-field-group">
              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-scene-title">
                  <span>Scene Title</span>
                  <span className="mono">{scene.id}</span>
                </label>
                <input
                  id="rf-scene-title"
                  className="rf-input"
                  value={scene.title}
                  onChange={(e) => onUpdateScene(selectedIndex, { title: e.target.value })}
                />
              </div>

              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-scene-url">
                  <span>Live UI URL (HTTPS)</span>
                  <span className={urlValidation.ok ? 'rf-field-ok' : 'rf-field-error'}>
                    {urlValidation.ok ? 'Verified' : 'Blocked'}
                  </span>
                </label>
                <input
                  id="rf-scene-url"
                  className="rf-input mono"
                  value={scene.url}
                  onChange={(e) => onUpdateScene(selectedIndex, { url: e.target.value })}
                />
                {!urlValidation.ok && (
                  <div className="rf-field-error">{urlValidation.reason}</div>
                )}
              </div>

              <div className="rf-field-row">
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-scene-dur">
                    <span>Duration</span>
                    <span className="tabular">{scene.durationSec.toFixed(1)}s</span>
                  </label>
                  <input
                    id="rf-scene-dur"
                    type="range"
                    min={1.5}
                    max={12}
                    step={0.5}
                    value={scene.durationSec}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, { durationSec: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-cap-pos">
                    <span>Caption Position</span>
                  </label>
                  <select
                    id="rf-cap-pos"
                    className="rf-select"
                    style={{ width: '100%' }}
                    value={scene.caption.position}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, {
                        caption: { ...scene.caption, position: e.target.value as CaptionPosition },
                      })
                    }
                  >
                    <option value="bottom">Bottom Safe Zone</option>
                    <option value="top">Top Safe Zone</option>
                    <option value="center">Center Overlay</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="rf-field-group">
              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-headline">
                  <span>Kinetic Headline</span>
                  <span
                    className={
                      selectedIndex === 0 && wordCount > 8 ? 'rf-field-error tabular' : 'tabular'
                    }
                  >
                    {wordCount} words{selectedIndex === 0 ? ' / 8 max' : ''}
                  </span>
                </label>
                <input
                  id="rf-headline"
                  className="rf-input"
                  value={scene.caption.headline}
                  onChange={(e) =>
                    onUpdateScene(selectedIndex, {
                      caption: { ...scene.caption, headline: e.target.value },
                    })
                  }
                />
              </div>

              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-subline">
                  <span>Supporting Subline</span>
                </label>
                <input
                  id="rf-subline"
                  className="rf-input"
                  value={scene.caption.subline ?? ''}
                  onChange={(e) =>
                    onUpdateScene(selectedIndex, {
                      caption: { ...scene.caption, subline: e.target.value },
                    })
                  }
                />
              </div>

              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-vo">
                  <span>Voiceover Track (Kokoro / edge-tts)</span>
                </label>
                <textarea
                  id="rf-vo"
                  className="rf-textarea"
                  value={scene.voiceover ?? ''}
                  onChange={(e) => onUpdateScene(selectedIndex, { voiceover: e.target.value })}
                />
              </div>
            </div>

            <div className="rf-field-group">
              <div className="rf-field-row">
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-from-scale">
                    <span>Zoom Start</span>
                    <span className="tabular">{scene.camera.fromScale.toFixed(2)}x</span>
                  </label>
                  <input
                    id="rf-from-scale"
                    type="range"
                    min={1.0}
                    max={1.8}
                    step={0.02}
                    value={scene.camera.fromScale}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, {
                        camera: { ...scene.camera, fromScale: Number(e.target.value) },
                      })
                    }
                  />
                </div>
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-to-scale">
                    <span>Zoom End</span>
                    <span className="tabular">{scene.camera.toScale.toFixed(2)}x</span>
                  </label>
                  <input
                    id="rf-to-scale"
                    type="range"
                    min={1.0}
                    max={1.8}
                    step={0.02}
                    value={scene.camera.toScale}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, {
                        camera: { ...scene.camera, toScale: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>

              <div className="rf-field-row">
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-fx">
                    <span>Focus X</span>
                    <span className="tabular">{Math.round(scene.camera.focusX * 100)}%</span>
                  </label>
                  <input
                    id="rf-fx"
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.02}
                    value={scene.camera.focusX}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, {
                        camera: { ...scene.camera, focusX: Number(e.target.value) },
                      })
                    }
                  />
                </div>
                <div className="rf-field">
                  <label className="rf-label" htmlFor="rf-fy">
                    <span>Focus Y</span>
                    <span className="tabular">{Math.round(scene.camera.focusY * 100)}%</span>
                  </label>
                  <input
                    id="rf-fy"
                    type="range"
                    min={0.1}
                    max={0.9}
                    step={0.02}
                    value={scene.camera.focusY}
                    onChange={(e) =>
                      onUpdateScene(selectedIndex, {
                        camera: { ...scene.camera, focusY: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>

              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-easing">
                  <span>Camera Easing</span>
                </label>
                <select
                  id="rf-easing"
                  className="rf-select"
                  style={{ width: '100%' }}
                  value={scene.camera.easing}
                  onChange={(e) =>
                    onUpdateScene(selectedIndex, {
                      camera: { ...scene.camera, easing: e.target.value as EasingMode },
                    })
                  }
                >
                  <option value="ease-in-out">Smooth Ease-In-Out</option>
                  <option value="ease-out">Fast Ease-Out</option>
                  <option value="linear">Linear Dolly</option>
                </select>
              </div>
            </div>

            <div className="rf-field-group">
              <div className="rf-label">
                <span>Playwright Capture Steps ({scene.actions.length}/16)</span>
                <button
                  type="button"
                  className="rf-btn"
                  disabled={scene.actions.length >= 16}
                  onClick={handleAddAction}
                >
                  <Plus size={12} />
                  Step
                </button>
              </div>
              <div className="rf-action-list">
                {scene.actions.map((act, aIdx) => (
                  <div key={aIdx} className="rf-action-row">
                    <select
                      aria-label={`Action ${aIdx + 1} type`}
                      className="rf-select"
                      value={act.type}
                      onChange={(e) =>
                        handleChangeActionType(aIdx, e.target.value as BrowserAction['type'])
                      }
                    >
                      <option value="wait">wait</option>
                      <option value="click">click</option>
                      <option value="hover">hover</option>
                      <option value="scroll">scroll</option>
                      <option value="type">type</option>
                    </select>
                    {act.type === 'wait' && (
                      <input
                        className="rf-input mono"
                        type="number"
                        min={0}
                        max={10000}
                        value={act.ms}
                        onChange={(e) => {
                          const next = [...scene.actions];
                          next[aIdx] = { type: 'wait', ms: Number(e.target.value) };
                          onUpdateScene(selectedIndex, { actions: next });
                        }}
                      />
                    )}
                    {act.type === 'scroll' && (
                      <input
                        className="rf-input mono"
                        type="number"
                        value={act.y}
                        onChange={(e) => {
                          const next = [...scene.actions];
                          next[aIdx] = { ...act, y: Number(e.target.value) };
                          onUpdateScene(selectedIndex, { actions: next });
                        }}
                      />
                    )}
                    {(act.type === 'click' || act.type === 'hover') && (
                      <input
                        className="rf-input mono"
                        placeholder="CSS selector"
                        value={act.selector}
                        onChange={(e) => {
                          const next = [...scene.actions];
                          next[aIdx] = { ...act, selector: e.target.value };
                          onUpdateScene(selectedIndex, { actions: next });
                        }}
                      />
                    )}
                    {act.type === 'type' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                        <input
                          className="rf-input mono"
                          placeholder="selector"
                          value={act.selector}
                          onChange={(e) => {
                            const next = [...scene.actions];
                            next[aIdx] = { ...act, selector: e.target.value };
                            onUpdateScene(selectedIndex, { actions: next });
                          }}
                        />
                        <input
                          className="rf-input mono"
                          placeholder="value"
                          value={act.value}
                          onChange={(e) => {
                            const next = [...scene.actions];
                            next[aIdx] = { ...act, value: e.target.value };
                            onUpdateScene(selectedIndex, { actions: next });
                          }}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      className="rf-icon-btn"
                      aria-label={`Remove action ${aIdx + 1}`}
                      onClick={() => handleRemoveAction(aIdx)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {activeTab === 'export' && (
          <>
            <div className="rf-field-group">
              <div className="rf-field-row">
                <button type="button" className="rf-btn rf-btn-primary" onClick={handleExportColab}>
                  <Download size={14} />
                  Colab GPU .ipynb
                </button>
                <button type="button" className="rf-btn" onClick={handleExportSpec}>
                  <FileJson size={14} />
                  Spec .json
                </button>
              </div>
              {exportError && <div className="rf-field-error">{exportError}</div>}
            </div>

            <div className="rf-field-group">
              <div className="rf-label">
                <span>Render Encoder Target</span>
                <div className="rf-segmented">
                  <button
                    type="button"
                    className="rf-seg-btn"
                    data-active={encoder === 'nvenc' ? 'true' : 'false'}
                    onClick={() => setEncoder('nvenc')}
                  >
                    NVENC GPU
                  </button>
                  <button
                    type="button"
                    className="rf-seg-btn"
                    data-active={encoder === 'cpu' ? 'true' : 'false'}
                    onClick={() => setEncoder('cpu')}
                  >
                    libx264 CPU
                  </button>
                </div>
              </div>

              <div className="rf-field">
                <div className="rf-label">
                  <span>Local / CI CLI Pipeline</span>
                  <button
                    type="button"
                    className="rf-btn rf-btn-ghost"
                    onClick={() => handleCopy(cliSnippet, 'CLI pipeline')}
                  >
                    <Copy size={12} />
                    Copy
                  </button>
                </div>
                <pre className="rf-code-box">{cliSnippet}</pre>
              </div>

              <div className="rf-field">
                <div className="rf-label">
                  <span>Compiled FFmpeg Argv ({ratio})</span>
                  <button
                    type="button"
                    className="rf-btn rf-btn-ghost"
                    onClick={() => handleCopy(ffmpegPreview, 'FFmpeg command')}
                  >
                    <Copy size={12} />
                    Copy
                  </button>
                </div>
                <pre className="rf-code-box">{ffmpegPreview}</pre>
              </div>
            </div>
          </>
        )}

        {activeTab === 'invariants' && (
          <>
            <div className="rf-field-group">
              {invariants.map((inv) => (
                <div key={inv.id} className="rf-invariant-row">
                  {inv.passed ? (
                    <CheckCircle2 size={16} color="#22c55e" style={{ flexShrink: 0, marginTop: 2 }} />
                  ) : (
                    <XCircle size={16} color="#ef4444" style={{ flexShrink: 0, marginTop: 2 }} />
                  )}
                  <div>
                    <div className="rf-inv-title">
                      <span className="mono" style={{ marginRight: 6, fontSize: 12 }}>
                        {inv.id}
                      </span>
                      {inv.title}
                    </div>
                    <div className="rf-inv-detail">{inv.detail}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="rf-field-group">
              <div className="rf-field">
                <label className="rf-label" htmlFor="rf-import-json">
                  <span>Import Storyboard JSON</span>
                </label>
                <textarea
                  id="rf-import-json"
                  className="rf-textarea mono"
                  placeholder='Paste a valid reelforge.spec.json object...'
                  value={importDraft}
                  onChange={(e) => setImportDraft(e.target.value)}
                />
                {importError && <div className="rf-field-error">{importError}</div>}
                <button
                  type="button"
                  className="rf-btn"
                  disabled={!importDraft.trim()}
                  onClick={handleApplyImport}
                >
                  Validate &amp; Load Spec
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

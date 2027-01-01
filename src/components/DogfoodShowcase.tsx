import { useState } from 'react';
import { Download, ExternalLink, Film, Image as ImageIcon } from 'lucide-react';

interface DemoItem {
  id: string;
  name: string;
  tagline: string;
  mp4Url: string;
  gifUrl: string;
  posterUrl: string;
  liveUrl: string;
  specs: string;
}

const DOGFOOD_DEMOS: DemoItem[] = [
  {
    id: 'flowstage',
    name: 'FlowStage — n8n Semantic Visual Diff',
    tagline:
      '3D spatial launch film: real 2880×1800 FlowStage UI sliced into floating Z-depth panels, kinetic 3,142-line JSON diff slash, elevated FS-AI-009 redline card, and beat-locked 120 BPM -14 LUFS real-track score.',
    mp4Url: 'demos/flowstage-16x9.mp4',
    gifUrl: 'demos/flowstage-readme.gif',
    posterUrl: 'demos/flowstage-scene-1.png',
    liveUrl: 'https://sunxiuguo.github.io/flowstage/',
    specs: '1920×1080 · 30fps · 26.4s · 3D Spatial Camera + Beat-Locked -14 LUFS Score',
  },
  {
    id: 'keydock',
    name: 'KeyDock — Lemon Squeezy 2027 Migration Hub',
    tagline:
      'Swiss editorial launch film: 2027-03-31 sunset countdown, animated drop-in Base URL swap, live migration ledger metrics, real UI workbench & custom D-major -14 LUFS score.',
    mp4Url: 'demos/keydock-16x9.mp4',
    gifUrl: 'demos/keydock-readme.gif',
    posterUrl: 'demos/keydock-scene-1.png',
    liveUrl: 'https://sunxiuguo.github.io/keydock/',
    specs: '1920×1080 · 30fps · 25.5s · GSAP + Custom -14 LUFS Score',
  },
];

export function DogfoodShowcase() {
  const [mediaMode, setMediaMode] = useState<Record<string, 'mp4' | 'gif'>>({
    flowstage: 'mp4',
    keydock: 'mp4',
  });

  return (
    <section className="rf-section" id="dogfood-demos">
      <div className="rf-section-header">
        <div>
          <h2>Flagship Launch Films — Real Production Demos</h2>
          <p>
            Full 1080p motion-graphics launch films combining kinetic typography, rebuilt UI
            choreography, live production captures, and beat-locked -14 LUFS original scores.
          </p>
        </div>
        <div className="rf-demo-specs">1080p · GSAP Choreography · Custom -14 LUFS Score</div>
      </div>

      <div className="rf-demo-grid">
        {DOGFOOD_DEMOS.map((demo) => {
          const mode = mediaMode[demo.id] ?? 'mp4';
          return (
            <article key={demo.id} className="rf-demo-card">
              <div className="rf-demo-media">
                {mode === 'mp4' ? (
                  <video
                    controls
                    playsInline
                    muted
                    loop
                    preload="metadata"
                    poster={demo.posterUrl}
                    src={demo.mp4Url}
                  />
                ) : (
                  <img src={demo.gifUrl} alt={`${demo.name} README GIF preview`} />
                )}
              </div>

              <div className="rf-demo-body">
                <div className="rf-demo-top">
                  <h3>{demo.name}</h3>
                  <div className="rf-segmented">
                    <button
                      type="button"
                      className="rf-seg-btn"
                      data-active={mode === 'mp4' ? 'true' : 'false'}
                      onClick={() => setMediaMode((m) => ({ ...m, [demo.id]: 'mp4' }))}
                    >
                      <Film size={12} />
                      MP4
                    </button>
                    <button
                      type="button"
                      className="rf-seg-btn"
                      data-active={mode === 'gif' ? 'true' : 'false'}
                      onClick={() => setMediaMode((m) => ({ ...m, [demo.id]: 'gif' }))}
                    >
                      <ImageIcon size={12} />
                      GIF
                    </button>
                  </div>
                </div>

                <div className="rf-demo-specs">{demo.specs}</div>
                <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-muted)' }}>
                  {demo.tagline}
                </p>

                <div className="rf-demo-actions">
                  <a className="rf-btn" href={demo.mp4Url} download>
                    <Download size={13} />
                    Download MP4
                  </a>
                  <a className="rf-btn" href={demo.gifUrl} download>
                    <Download size={13} />
                    README GIF
                  </a>
                  <a
                    className="rf-btn rf-btn-ghost"
                    href={demo.liveUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={13} />
                    Live App
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

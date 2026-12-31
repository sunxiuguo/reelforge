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
      'Captured live from sunxiuguo.github.io/flowstage/ across Graph Diff, Security Redline Audit, Promote to Prod, and GitHub Action.',
    mp4Url: 'demos/flowstage-16x9.mp4',
    gifUrl: 'demos/flowstage-readme.gif',
    posterUrl: 'demos/flowstage-scene-1.png',
    liveUrl: 'https://sunxiuguo.github.io/flowstage/',
    specs: '1280×720 · 30fps · 14.0s · 4 Real UI Scenes',
  },
  {
    id: 'keydock',
    name: 'KeyDock — Lemon Squeezy 2027 Migration Hub',
    tagline:
      'Captured live from sunxiuguo.github.io/keydock/ across Migration Audit, Drop-in API Sandbox, Ed25519 Offline Signer, and MoR Webhooks.',
    mp4Url: 'demos/keydock-16x9.mp4',
    gifUrl: 'demos/keydock-readme.gif',
    posterUrl: 'demos/keydock-scene-1.png',
    liveUrl: 'https://sunxiuguo.github.io/keydock/',
    specs: '1280×720 · 30fps · 14.0s · 4 Real UI Scenes',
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
          <h2>Rendered With ReelForge — Real Dogfood Teasers</h2>
          <p>
            Every frame below was captured directly from live production web apps using Playwright and
            composited by the ReelForge FFmpeg engine. Zero mockups, zero manual screen recording.
          </p>
        </div>
        <div className="rf-demo-specs">NVENC GPU Verified · Frame-0 Hook · Safe-Zone Captions</div>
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

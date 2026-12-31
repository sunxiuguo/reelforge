import { Check, ExternalLink, Mail } from 'lucide-react';

interface SprintTier {
  id: string;
  name: string;
  usd: string;
  cny: string;
  sla: string;
  featured: boolean;
  bullets: string[];
  mailSubject: string;
  afdianLabel: string;
}

const SPRINT_TIERS: SprintTier[] = [
  {
    id: 'hero',
    name: 'Launch Hero Pack',
    usd: '$299',
    cny: '¥1,999',
    sla: '48h delivery',
    featured: false,
    bullets: [
      '1× 45–60s 1080p60 16:9 Launch Hero video (Product Hunt / Website / X)',
      '100% real Playwright UI capture with smooth studio zooms & kinetic captions',
      'Studio voiceover + -14 LUFS sound mix + 15s GitHub README GIF',
      'Zero founder recording required — send only your live URL + 1 round of edits',
    ],
    mailSubject: 'ReelForge 48h Launch Hero Pack ($299) — URL Enclosed',
    afdianLabel: '爱发电直付 ¥1,999',
  },
  {
    id: '4ratio',
    name: '4-Ratio Full Launch Pack',
    usd: '$599',
    cny: '¥3,999',
    sla: '48h delivery',
    featured: true,
    bullets: [
      'Everything in Launch Hero Pack (16:9 master + 15s README GIF)',
      '3× 9:16 vertical hook variants (Reels / Shorts / TikTok / Xiaohongshu safe zones)',
      '1:1 X/LinkedIn feed cut + 4:5 portrait feed cut + 3 high-contrast thumbnails',
      'Full reproducible ReelForge JSON spec + Colab GPU render notebook included',
    ],
    mailSubject: 'ReelForge 48h 4-Ratio Launch Pack ($599) — URL Enclosed',
    afdianLabel: '爱发电直付 ¥3,999',
  },
  {
    id: 'global',
    name: 'Global 3-Language Pack',
    usd: '$999',
    cny: '¥5,999',
    sla: '72h delivery',
    featured: false,
    bullets: [
      'Complete 4-Ratio Full Launch Pack localized into 3 target languages',
      'Native-accent studio voiceover + verified localized UI captions per market',
      'Ideal for cross-border SaaS, indie DevTools, and DTC international launches',
      'Private Google Drive delivery folder + reusable multi-language spec bundle',
    ],
    mailSubject: 'ReelForge 72h Global 3-Language Video Pack ($999) — URL Enclosed',
    afdianLabel: '爱发电直付 ¥5,999',
  },
];

export function SprintPricing() {
  return (
    <section className="rf-section" id="launch-sprint">
      <div className="rf-section-header">
        <div>
          <h2>48h Done-For-You Launch Video Sprint</h2>
          <p>
            Need a commercial Product Hunt, Show HN, or X launch film without spending 15 hours
            recording and editing? Send your URL — we script, capture, GPU-render, and deliver in 48
            hours.
          </p>
        </div>
        <div className="rf-demo-specs">Open-Source CLI Free Forever · Paid Sprint For Speed</div>
      </div>

      <div className="rf-pricing-grid">
        {SPRINT_TIERS.map((tier) => {
          const mailHref = `mailto:sunxg5512@gmail.com?subject=${encodeURIComponent(
            tier.mailSubject,
          )}&body=${encodeURIComponent(
            `Hi,\n\nI want to book the ${tier.name} (${tier.usd}).\n\nProduct URL:\nTarget launch date:\nKey feature to highlight:\n`,
          )}`;

          return (
            <div key={tier.id} className="rf-tier" data-featured={tier.featured ? 'true' : 'false'}>
              <div className="rf-tier-head">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3>{tier.name}</h3>
                  <span className="rf-demo-specs">{tier.sla}</span>
                </div>
                <div className="rf-price-row">
                  <span className="rf-price-usd">{tier.usd}</span>
                  <span className="rf-price-cny">/ {tier.cny}</span>
                </div>
              </div>

              <ul className="rf-tier-list">
                {tier.bullets.map((item) => (
                  <li key={item}>
                    <Check size={15} color="#f05a28" style={{ flexShrink: 0, marginTop: 3 }} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="rf-tier-ctas">
                <a
                  href={mailHref}
                  className={tier.featured ? 'rf-btn rf-btn-primary' : 'rf-btn'}
                >
                  <Mail size={14} />
                  Book Sprint ({tier.usd})
                </a>
                <a
                  href="https://afdian.com/a/neatjar"
                  target="_blank"
                  rel="noreferrer"
                  className="rf-btn"
                >
                  <ExternalLink size={14} />
                  {tier.afdianLabel}
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

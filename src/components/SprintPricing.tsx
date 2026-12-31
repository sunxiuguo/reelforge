import { type FormEvent, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Mail,
  Send,
} from 'lucide-react';
import {
  AFDIAN_PAY_URL,
  DIRECT_CONTACT_EMAIL,
  formatReelForgeSummary,
  type PaymentRailOption,
  type ReelForgeLeadPayload,
  submitReelForgeLead,
} from '../engine/lead-api.ts';

interface SprintTier {
  id: string;
  name: string;
  planValue: string;
  usd: string;
  cny: string;
  sla: string;
  featured: boolean;
  bullets: string[];
  afdianLabel: string;
}

const SPRINT_TIERS: SprintTier[] = [
  {
    id: 'hero',
    name: 'Launch Hero Pack',
    planValue: 'Launch Hero Pack ($299 / ¥1,999 · 48h)',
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
    afdianLabel: '爱发电直付 ¥1,999',
  },
  {
    id: '4ratio',
    name: '4-Ratio Full Launch Pack',
    planValue: '4-Ratio Full Launch Pack ($599 / ¥3,999 · 48h)',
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
    afdianLabel: '爱发电直付 ¥3,999',
  },
  {
    id: 'global',
    name: 'Global 3-Language Pack',
    planValue: 'Global 3-Language Pack ($999 / ¥5,999 · 72h)',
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
    afdianLabel: '爱发电直付 ¥5,999',
  },
];

export function SprintPricing() {
  const [selectedPlan, setSelectedPlan] = useState<string>(SPRINT_TIERS[1].planValue);
  const [email, setEmail] = useState('');
  const [projectUrl, setProjectUrl] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentRailOption>('usd-invoice');
  const [notes, setNotes] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    ref: string;
    message: string;
    submitted: ReelForgeLeadPayload;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedTier =
    SPRINT_TIERS.find((t) => t.planValue === selectedPlan) ?? SPRINT_TIERS[1];

  const selectTier = (planValue: string, preferredRail?: PaymentRailOption) => {
    if (submitting) return;
    setSelectedPlan(planValue);
    if (preferredRail) setPaymentMethod(preferredRail);
    setReceipt(null);
    setError(null);
    const el = document.getElementById('rf-sprint-booking-form');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const currentPayload: ReelForgeLeadPayload = {
    product: 'reelforge',
    plan: selectedPlan,
    email,
    projectUrl,
    paymentMethod,
    notes,
    website_hp: honeypot,
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const snapshot: ReelForgeLeadPayload = { ...currentPayload };
    setSubmitting(true);
    setError(null);
    const res = await submitReelForgeLead(snapshot);
    setSubmitting(false);
    if (res.ok) {
      setReceipt({
        ref: res.ref,
        message:
          res.message ??
          'Sprint brief logged. Fixed scope confirmation & payment link will arrive within 12 hours.',
        submitted: snapshot,
      });
    } else {
      setError(res.error);
    }
  };

  const activeSummaryPayload = receipt?.submitted ?? currentPayload;
  const activeTier =
    SPRINT_TIERS.find((t) => t.planValue === activeSummaryPayload.plan) ?? selectedTier;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        formatReelForgeSummary(activeSummaryPayload, receipt?.ref),
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const backupMailHref = `mailto:${DIRECT_CONTACT_EMAIL}?subject=${encodeURIComponent(
    `ReelForge Sprint: ${activeSummaryPayload.plan}${receipt ? ` [${receipt.ref}]` : ''}`,
  )}&body=${encodeURIComponent(formatReelForgeSummary(activeSummaryPayload, receipt?.ref))}`;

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
        {SPRINT_TIERS.map((tier) => (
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
              <button
                type="button"
                className={tier.featured ? 'rf-btn rf-btn-primary' : 'rf-btn'}
                disabled={submitting}
                onClick={() => selectTier(tier.planValue, 'usd-invoice')}
              >
                <Send size={14} />
                Book Sprint ({tier.usd})
              </button>
              <button
                type="button"
                className="rf-btn"
                disabled={submitting}
                onClick={() => selectTier(tier.planValue, 'afdian-cny')}
              >
                <CreditCard size={14} />
                {tier.afdianLabel}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div id="rf-sprint-booking-form" className="rf-lead-card">
        <div className="rf-lead-head">
          <div>
            <h3>Submit Launch Brief &amp; Lock Your {activeTier.sla} Production Slot</h3>
            <p>
              {receipt
                ? `Confirmed for ${activeTier.name} (${activeTier.usd} / ${activeTier.cny} · ${activeTier.sla}) · Ref ${receipt.ref}`
                : `Instant reference ID issued directly in browser — 50% deposit or escrow before full production, ${activeTier.sla} SLA, up to 2 revision rounds.`}
            </p>
          </div>
        </div>

        {receipt ? (
          <div className="rf-lead-success" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <CheckCircle2 size={17} color="#10b981" />
              <span>Brief Logged · Reference ID <code>{receipt.ref}</code></span>
            </div>
            <p style={{ margin: '6px 0 12px', color: 'var(--ink-muted)', fontSize: 13.5 }}>
              {receipt.submitted.paymentMethod === 'afdian-cny'
                ? `${receipt.message} For CNY payment via Afdian, select the ${activeTier.cny} tier and include Ref ${receipt.ref} in your order note.`
                : `${receipt.message} We will email your ${activeTier.name} (${activeTier.sla}) confirmation and ${receipt.submitted.paymentMethod} link referencing ${receipt.ref}.`}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {receipt.submitted.paymentMethod === 'afdian-cny' && (
                <a href={AFDIAN_PAY_URL} target="_blank" rel="noreferrer" className="rf-btn rf-btn-primary">
                  <CreditCard size={14} />
                  打开爱发电 ({activeTier.cny} · 备注 {receipt.ref})
                  <ExternalLink size={12} />
                </a>
              )}
              <button type="button" className="rf-btn" onClick={() => void handleCopy()}>
                <Copy size={14} />
                {copied ? 'Copied Brief' : 'Copy Brief Summary'}
              </button>
              <button type="button" className="rf-btn rf-btn-ghost" onClick={() => setReceipt(null)}>
                Submit Another Brief
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="rf-lead-form">
            <input
              type="text"
              name="website_hp"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
              style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
            />

            <div className="rf-lead-grid">
              <label className="rf-lead-field">
                <span>Sprint Pack</span>
                <select
                  className="rf-select"
                  value={selectedPlan}
                  onChange={(e) => setSelectedPlan(e.target.value)}
                  disabled={submitting}
                  required
                >
                  {SPRINT_TIERS.map((tier) => (
                    <option key={tier.id} value={tier.planValue}>
                      {tier.planValue}
                    </option>
                  ))}
                </select>
              </label>

              <label className="rf-lead-field">
                <span>Work Email *</span>
                <input
                  type="email"
                  className="rf-input"
                  placeholder="founder@yourproduct.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>

              <label className="rf-lead-field">
                <span>Live Product or GitHub URL</span>
                <input
                  type="text"
                  className="rf-input"
                  placeholder="https://yourproduct.com"
                  value={projectUrl}
                  onChange={(e) => setProjectUrl(e.target.value)}
                />
              </label>

              <label className="rf-lead-field">
                <span>Preferred Settlement Rail</span>
                <select
                  className="rf-select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentRailOption)}
                  disabled={submitting}
                >
                  <option value="usd-invoice">USD Fixed Quote (Upwork / Wise / Invoice)</option>
                  <option value="afdian-cny">CNY 爱发电直付 (Alipay / WeChat)</option>
                  <option value="upwork">Upwork Escrow Contract</option>
                  <option value="wise">Wise Bank Transfer</option>
                </select>
              </label>
            </div>

            <label className="rf-lead-field">
              <span>Target Launch Date &amp; Key Features to Highlight (Optional)</span>
              <textarea
                className="rf-textarea"
                rows={2}
                placeholder="e.g. Launching on Show HN / Product Hunt next Tuesday — focus on real-time editor and CLI workflow..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>

            {error && (
              <div className="rf-lead-error" role="alert">
                {error}
              </div>
            )}

            <div className="rf-lead-actions">
              <button type="submit" className="rf-btn rf-btn-primary" disabled={submitting}>
                <Send size={14} />
                {submitting ? 'Submitting…' : 'Submit Brief & Get Ref ID'}
              </button>
              <button type="button" className="rf-btn" onClick={() => void handleCopy()}>
                <Copy size={14} />
                {copied ? 'Copied' : 'Copy Summary'}
              </button>
              <a href={backupMailHref} className="rf-btn rf-btn-ghost">
                <Mail size={14} />
                Backup Email ({DIRECT_CONTACT_EMAIL})
              </a>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

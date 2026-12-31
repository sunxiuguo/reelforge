export const LEADS_API_ENDPOINT = 'https://growth-leads-api.sunxiuguo.workers.dev/api/lead';
export const AFDIAN_PAY_URL = 'https://afdian.com/a/neatjar';
export const DIRECT_CONTACT_EMAIL = 'sunxg5512@gmail.com';
export const REQUEST_TIMEOUT_MS = 12000;

export const PACK_OPTIONS = [
  'Launch Hero Pack ($299 / ¥1,999 · 48h)',
  '4-Ratio Full Launch Pack ($599 / ¥3,999 · 48h)',
  'Global 3-Language Pack ($999 / ¥5,999 · 72h)',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_REF_RE = /^LD-\d{8}-[A-F0-9]{6}$/;
const ALLOWED_RAILS = new Set(['wise', 'upwork', 'usd-invoice', 'afdian-cny']);

export function getPackSla(plan) {
  return typeof plan === 'string' && /\b72h\b/i.test(plan) ? '72h' : '48h';
}

export function sanitizeHttpUrl(raw, allowBareDomain = false) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  let candidate = trimmed;
  if (allowBareDomain && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.protocol}//${parsed.host}${cleanPath}`.slice(0, 300);
  } catch {
    return '';
  }
}

export function validateTeaserInput(input) {
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const plan = typeof input?.plan === 'string' ? input.plan.trim() : '';
  const rawUrl = typeof input?.projectUrl === 'string' ? input.projectUrl.trim() : '';

  if (!plan || plan.length > 120) {
    return 'Please choose a launch film package.';
  }
  if (!email || email.length > 180 || !EMAIL_RE.test(email)) {
    return 'Please enter a valid work email so we can send your confirmation.';
  }
  if (rawUrl && !sanitizeHttpUrl(rawUrl, true)) {
    return 'Please enter a valid http(s) product URL or leave the URL field blank.';
  }
  return null;
}

export function buildTeaserSummary(payload, ref = '') {
  return [
    `ReelForge Launch Film Sprint${ref ? ` (${ref})` : ''}`,
    payload.company ? `Product: ${payload.company}` : '',
    `Pack: ${payload.plan}`,
    `Email: ${payload.email}`,
    payload.projectUrl ? `URL: ${payload.projectUrl}` : '',
    `Preferred Payment Rail: ${payload.paymentMethod}`,
    payload.notes ? `Notes: ${payload.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function railExplanation(method, paymentOptions, ref = '') {
  if (method === 'upwork') {
    const detail =
      paymentOptions && typeof paymentOptions.upworkDirectContract === 'string'
        ? paymentOptions.upworkDirectContract
        : 'Upwork Direct Contract Escrow (card/PayPal protected, no Upwork account needed)';
    return `Selected rail: ${detail}. We will email your fixed-scope escrow link within 2 hours.`;
  }
  if (method === 'wise') {
    const detail =
      paymentOptions && typeof paymentOptions.wiseToAlipayCny === 'string'
        ? paymentOptions.wiseToAlipayCny
        : 'Wise transfer (fastest, zero buyer platform fee)';
    return `Selected rail: ${detail}. We will email exact transfer details and scope confirmation within 2 hours.`;
  }
  if (method === 'afdian-cny') {
    return `Selected rail: CNY 爱发电直付 (Alipay / WeChat). Open Afdian below and include ${ref || 'your Ref ID'} in the order note after scope confirmation.`;
  }
  return 'Selected rail: Written USD invoice & scope sheet. We will confirm final deliverables and payment link within 2 hours.';
}

export async function submitTeaserLead(
  input,
  fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
) {
  const validationError = validateTeaserInput(input);
  if (validationError) {
    return { ok: false, error: validationError, kind: 'validation' };
  }

  const rail = ALLOWED_RAILS.has(input.paymentMethod) ? input.paymentMethod : 'wise';
  const payload = {
    product: 'reelforge',
    plan: input.plan.trim().slice(0, 120),
    email: input.email.trim().toLowerCase().slice(0, 180),
    company: typeof input.company === 'string' ? input.company.trim().slice(0, 120) : '',
    projectUrl: sanitizeHttpUrl(input.projectUrl || '', true),
    paymentMethod: rail,
    notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 1500) : '',
    pageUrl: sanitizeHttpUrl(
      input.pageUrl ?? (typeof globalThis.location !== 'undefined' ? globalThis.location.href : ''),
      false,
    ),
    website_hp: typeof input.website_hp === 'string' ? input.website_hp : '',
  };

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const opts = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    };
    if (controller) opts.signal = controller.signal;

    const response = await fetchImpl(LEADS_API_ENDPOINT, opts);
    let data = null;
    try {
      data = await response.json();
    } catch (parseErr) {
      if (parseErr && parseErr.name === 'AbortError') {
        throw parseErr;
      }
      data = null;
    }

    if (
      response.status === 201 &&
      data &&
      data.ok === true &&
      typeof data.ref === 'string' &&
      VALID_REF_RE.test(data.ref)
    ) {
      return {
        ok: true,
        ref: data.ref,
        receivedAt:
          typeof data.receivedAt === 'string' ? data.receivedAt : new Date().toISOString(),
        message:
          typeof data.message === 'string'
            ? data.message
            : 'Request recorded. Fixed-scope confirmation and payment link will arrive within 2 hours.',
        paymentOptions:
          data.paymentOptions && typeof data.paymentOptions === 'object' ? data.paymentOptions : {},
        payload,
      };
    }

    if (response.status === 201) {
      return {
        ok: false,
        kind: 'uncertain',
        payload,
        error:
          'Your request may already have been logged (HTTP 201 with unreadable receipt). Please use the backup email or copy summary below instead of resubmitting.',
      };
    }

    const code = data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`;
    return {
      ok: false,
      kind: 'server',
      payload,
      error: `Could not record request (${code}). Use the backup email or copy summary below.`,
    };
  } catch (err) {
    const timedOut = Boolean(
      (err && err.name === 'AbortError') || (controller && controller.signal.aborted),
    );
    return {
      ok: false,
      kind: timedOut ? 'timeout' : 'network',
      payload,
      error: timedOut
        ? 'Request timed out (it may already have been logged). Use the backup email or copy summary below instead of resubmitting.'
        : `Network blocked or offline. Copy the brief summary or email ${DIRECT_CONTACT_EMAIL} directly.`,
    };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

function buildDialogMarkup(doc, company, defaultPack, defaultProjectUrl) {
  const safeCompany = company || 'Your Product';
  const dialog = doc.createElement('dialog');
  dialog.className = 'rf-book-dialog';
  dialog.id = 'rfTeaserBookDialog';
  dialog.setAttribute('aria-labelledby', 'rfBookTitle');
  dialog.tabIndex = -1;

  dialog.innerHTML = `
    <div class="rf-book-head">
      <div>
        <h2 class="rf-book-title" id="rfBookTitle"></h2>
      </div>
      <button type="button" class="rf-book-close" id="rfBookClose" aria-label="Close booking dialog">&times;</button>
    </div>
    <p class="rf-book-sub" id="rfBookSub"></p>

    <form id="rfBookForm" novalidate>
      <fieldset id="rfBookFields" class="rf-book-fieldset">
        <div class="rf-book-hp" aria-hidden="true">
          <label for="rfBookHp">Website</label>
          <input id="rfBookHp" name="website_hp" type="text" tabindex="-1" autocomplete="off">
        </div>
        <div class="rf-book-field">
          <label for="rfBookPack">Launch Film Package</label>
          <select id="rfBookPack" name="plan"></select>
        </div>
        <div class="rf-book-field">
          <label for="rfBookEmail">Work Email *</label>
          <input id="rfBookEmail" name="email" type="email" required maxlength="180" autocomplete="email" placeholder="founder@yourproduct.com">
        </div>
        <div class="rf-book-field">
          <label for="rfBookUrl">Product or Launch URL</label>
          <input id="rfBookUrl" name="projectUrl" type="url" maxlength="300" placeholder="https://yourproduct.com">
        </div>
        <div class="rf-book-field">
          <label for="rfBookRail">Preferred Payment Rail</label>
          <select id="rfBookRail" name="paymentMethod">
            <option value="wise">Wise Transfer (fastest &middot; 0% buyer fee)</option>
            <option value="upwork">Upwork Escrow (card/PayPal &middot; no account needed)</option>
            <option value="usd-invoice">USD Invoice / Decide on Reply</option>
            <option value="afdian-cny">CNY 爱发电直付 (Alipay / WeChat)</option>
          </select>
        </div>
        <div class="rf-book-field">
          <label for="rfBookNotes">Target Launch Date &amp; Must-Show Flows (optional)</label>
          <textarea id="rfBookNotes" name="notes" rows="2" maxlength="1500" placeholder="e.g. Launching next week — highlight CLI workflow and real-time review"></textarea>
        </div>
        <div class="rf-book-error" id="rfBookError" role="alert"></div>
        <div class="rf-book-fallback" id="rfBookFallback">
          <span>Backup path:</span>
          <button type="button" class="btn ghost rf-book-mini" id="rfBookCopySummary">Copy Summary</button>
          <a class="btn ghost rf-book-mini" id="rfBookMailto" href="mailto:${DIRECT_CONTACT_EMAIL}">Email ${DIRECT_CONTACT_EMAIL}</a>
        </div>
        <button type="submit" class="btn primary rf-book-submit" id="rfBookSubmit"></button>
      </fieldset>
      <p class="rf-book-note">No payment collected on this form. You get a tracked Reference ID instantly and written fixed-scope confirmation within 2 hours.</p>
    </form>

    <div class="rf-book-success" id="rfBookSuccess" aria-live="polite">
      <p class="rf-book-sub" id="rfBookSuccessMsg" style="margin-bottom:8px;"></p>
      <div class="rf-book-refbox">
        <div>
          <div class="rf-book-reflabel">Tracking reference</div>
          <div class="rf-book-refcode" id="rfBookRefCode"></div>
        </div>
        <button type="button" class="btn ghost rf-book-mini" id="rfBookCopyRef">Copy Ref</button>
      </div>
      <div class="rf-book-railnote" id="rfBookRailNote"></div>
      <div class="rf-book-success-actions">
        <a class="btn primary" id="rfBookAfdianLink" href="${AFDIAN_PAY_URL}" target="_blank" rel="noopener noreferrer" style="display:none;">Open Afdian (CNY)</a>
        <button type="button" class="btn ghost" id="rfBookDone">Back to Teaser</button>
      </div>
    </div>
  `;

  dialog.querySelector('#rfBookTitle').textContent = `Book Launch Film — ${safeCompany}`;

  const packSelect = dialog.querySelector('#rfBookPack');
  const packs = PACK_OPTIONS.includes(defaultPack) ? PACK_OPTIONS : [defaultPack, ...PACK_OPTIONS];
  for (const label of packs) {
    const opt = doc.createElement('option');
    opt.value = label;
    opt.textContent = label;
    if (label === defaultPack) opt.selected = true;
    packSelect.appendChild(opt);
  }

  const urlInput = dialog.querySelector('#rfBookUrl');
  urlInput.value = defaultProjectUrl || '';
  urlInput.defaultValue = defaultProjectUrl || '';

  return dialog;
}

export function initTeaserBooking(doc = globalThis.document, fetchImpl = globalThis.fetch) {
  if (!doc || typeof doc.querySelector !== 'function') return null;
  const root = doc.querySelector('main[data-company]');
  if (!root || doc.getElementById('rfTeaserBookDialog')) return null;

  const company = (root.getAttribute('data-company') || '').trim();
  const defaultProjectUrl = sanitizeHttpUrl(root.getAttribute('data-project-url') || '', true);
  const defaultPack = (root.getAttribute('data-default-pack') || PACK_OPTIONS[0]).trim();

  const dialog = buildDialogMarkup(doc, company, defaultPack, defaultProjectUrl);
  doc.body.appendChild(dialog);

  const closeBtn = dialog.querySelector('#rfBookClose');
  const doneBtn = dialog.querySelector('#rfBookDone');
  const form = dialog.querySelector('#rfBookForm');
  const fieldsEl = dialog.querySelector('#rfBookFields');
  const subEl = dialog.querySelector('#rfBookSub');
  const packSelect = dialog.querySelector('#rfBookPack');
  const emailInput = dialog.querySelector('#rfBookEmail');
  const urlInput = dialog.querySelector('#rfBookUrl');
  const railSelect = dialog.querySelector('#rfBookRail');
  const notesInput = dialog.querySelector('#rfBookNotes');
  const hpInput = dialog.querySelector('#rfBookHp');
  const errEl = dialog.querySelector('#rfBookError');
  const fallbackEl = dialog.querySelector('#rfBookFallback');
  const copySummaryBtn = dialog.querySelector('#rfBookCopySummary');
  const mailtoLink = dialog.querySelector('#rfBookMailto');
  const submitBtn = dialog.querySelector('#rfBookSubmit');
  const successBox = dialog.querySelector('#rfBookSuccess');
  const successMsgEl = dialog.querySelector('#rfBookSuccessMsg');
  const refCodeEl = dialog.querySelector('#rfBookRefCode');
  const copyRefBtn = dialog.querySelector('#rfBookCopyRef');
  const railNoteEl = dialog.querySelector('#rfBookRailNote');
  const afdianLink = dialog.querySelector('#rfBookAfdianLink');

  let lastTrigger = null;
  let lastSummary = '';
  let lastRef = '';
  let inFlight = false;
  let unseenOutcome = false;

  function syncPackCopy(planOverride) {
    const planText = typeof planOverride === 'string' && planOverride ? planOverride : (packSelect.value || defaultPack);
    const sla = getPackSla(planText);
    subEl.textContent = `45\u201360s 1080p60 voiced launch film + README GIF \u00b7 50% deposit or escrow \u00b7 ${sla} delivery \u00b7 up to 2 revision rounds.`;
    if (!inFlight) {
      submitBtn.textContent = `Reserve ${sla} Launch Slot \u2192`;
    }
  }

  function clearEphemeralPii() {
    lastSummary = '';
    mailtoLink.href = `mailto:${DIRECT_CONTACT_EMAIL}`;
  }

  function resetFormToDefaults() {
    if (typeof form.reset === 'function') form.reset();
    urlInput.value = defaultProjectUrl;
    packSelect.value = defaultPack;
    syncPackCopy();
  }

  function fallbackMailUrl() {
    return (
      `mailto:${DIRECT_CONTACT_EMAIL}?subject=` +
      encodeURIComponent(`Launch Film Request (${company || 'ReelForge'}): ${defaultPack}`)
    );
  }

  function openModal(trigger) {
    if (typeof dialog.showModal !== 'function') {
      if (typeof globalThis.location !== 'undefined') {
        globalThis.location.href = fallbackMailUrl();
      }
      return;
    }
    if (dialog.open) return;
    lastTrigger = trigger || doc.activeElement;
    if (!inFlight && unseenOutcome) {
      unseenOutcome = false;
    } else if (!inFlight) {
      errEl.classList.remove('is-visible');
      errEl.textContent = '';
      fallbackEl.classList.remove('is-visible');
      form.style.display = 'block';
      successBox.classList.remove('is-visible');
      afdianLink.style.display = 'none';
      fieldsEl.disabled = false;
      submitBtn.disabled = false;
      syncPackCopy();
      if (!urlInput.value.trim() && defaultProjectUrl) {
        urlInput.value = defaultProjectUrl;
      }
    }
    dialog.showModal();
    setTimeout(() => {
      if (form.style.display !== 'none' && !inFlight) {
        emailInput.focus();
      } else {
        dialog.focus();
      }
    }, 0);
  }

  function closeModal() {
    if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    }
    if (!inFlight) {
      unseenOutcome = false;
      resetFormToDefaults();
      clearEphemeralPii();
    }
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
    }
  }

  syncPackCopy();
  packSelect.addEventListener('change', () => syncPackCopy());

  doc.querySelectorAll('[data-rf-book-open]').forEach((btn) => {
    btn.addEventListener('click', () => openModal(btn));
  });

  closeBtn.addEventListener('click', closeModal);
  doneBtn.addEventListener('click', closeModal);
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    if (e.clientX === 0 && e.clientY === 0) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inside) closeModal();
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeModal();
  });

  copySummaryBtn.addEventListener('click', () => {
    if (!lastSummary || !globalThis.navigator?.clipboard) return;
    globalThis.navigator.clipboard
      .writeText(lastSummary)
      .then(() => {
        copySummaryBtn.textContent = 'Copied';
        setTimeout(() => {
          copySummaryBtn.textContent = 'Copy Summary';
        }, 1800);
      })
      .catch(() => {});
  });

  copyRefBtn.addEventListener('click', () => {
    if (!lastRef || !globalThis.navigator?.clipboard) return;
    globalThis.navigator.clipboard
      .writeText(lastRef)
      .then(() => {
        copyRefBtn.textContent = 'Copied';
        setTimeout(() => {
          copyRefBtn.textContent = 'Copy Ref';
        }, 1800);
      })
      .catch(() => {});
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (inFlight) return;

    errEl.classList.remove('is-visible');
    fallbackEl.classList.remove('is-visible');

    const input = {
      company,
      plan: packSelect.value || defaultPack,
      email: emailInput.value,
      projectUrl: urlInput.value,
      paymentMethod: railSelect.value || 'wise',
      notes: notesInput.value,
      website_hp: hpInput.value || '',
    };

    const validationErr = validateTeaserInput(input);
    if (validationErr) {
      errEl.textContent = validationErr;
      errEl.classList.add('is-visible');
      if (/email/i.test(validationErr)) emailInput.focus();
      else if (/url/i.test(validationErr)) urlInput.focus();
      return;
    }

    inFlight = true;
    fieldsEl.disabled = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Recording request...';

    const res = await submitTeaserLead(input, fetchImpl);
    inFlight = false;
    fieldsEl.disabled = false;

    if (res.ok) {
      lastRef = res.ref;
      successMsgEl.textContent = res.message;
      refCodeEl.textContent = res.ref;
      railNoteEl.textContent = railExplanation(
        res.payload.paymentMethod,
        res.paymentOptions,
        res.ref,
      );
      afdianLink.style.display = res.payload.paymentMethod === 'afdian-cny' ? 'inline-flex' : 'none';
      resetFormToDefaults();
      syncPackCopy(res.payload.plan);
      clearEphemeralPii();
      form.style.display = 'none';
      successBox.classList.add('is-visible');
      if (dialog.open) {
        dialog.focus();
      } else {
        unseenOutcome = true;
      }
      return;
    }

    const fallbackPayload = res.payload || {
      company,
      plan: input.plan,
      email: input.email.trim().toLowerCase(),
      projectUrl: sanitizeHttpUrl(input.projectUrl, true),
      paymentMethod: input.paymentMethod,
      notes: input.notes.trim(),
    };
    lastSummary = buildTeaserSummary(fallbackPayload);
    mailtoLink.href =
      `mailto:${DIRECT_CONTACT_EMAIL}?subject=` +
      encodeURIComponent(`Launch Film Request (${company || 'ReelForge'}): ${fallbackPayload.plan}`) +
      '&body=' +
      encodeURIComponent(lastSummary);
    errEl.textContent = res.error;
    errEl.classList.add('is-visible');
    fallbackEl.classList.add('is-visible');
    submitBtn.disabled = false;
    syncPackCopy();
    if (!dialog.open) {
      unseenOutcome = true;
    }
  });

  return { dialog, openModal, closeModal };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initTeaserBooking(document), { once: true });
  } else {
    initTeaserBooking(document);
  }
}

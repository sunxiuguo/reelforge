import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildTeaserSummary,
  getPackSla,
  initTeaserBooking,
  LEADS_API_ENDPOINT,
  PACK_OPTIONS,
  railExplanation,
  sanitizeHttpUrl,
  submitTeaserLead,
  validateTeaserInput,
} from '../public/teasers/teaser-booking.js';

const TEASERS_DIR = path.resolve(import.meta.dirname, '../public/teasers');
const TEASER_PAGES = [
  { file: 'chorus-review.html', mp4: 'chorus-review-16x9.mp4', company: 'Chorus Review', accent: '#2563eb' },
  { file: 'delivrie.html', mp4: 'delivrie-16x9.mp4', company: 'Delivrie', accent: '#b45309' },
  { file: 'viewergap.html', mp4: 'viewergap-16x9.mp4', company: 'ViewerGap', accent: '#b91c1c' },
];

describe('ReelForge teaser booking module', () => {
  it('sanitizes http(s) URLs and strips credentials, query strings, and hashes', () => {
    expect(
      sanitizeHttpUrl('https://user:secret@buildwithchorus.com/review?token=abc#hero', false),
    ).toBe('https://buildwithchorus.com/review');
    expect(sanitizeHttpUrl('delivrie.io/', true)).toBe('https://delivrie.io');
    expect(sanitizeHttpUrl('javascript:alert(1)', true)).toBe('');
    expect(sanitizeHttpUrl('not-a-domain', true)).toBe('');
    expect(getPackSla(PACK_OPTIONS[0])).toBe('48h');
    expect(getPackSla(PACK_OPTIONS[2])).toBe('72h');
  });

  it('validates email, package, and optional URL before network calls', async () => {
    expect(validateTeaserInput({ plan: '', email: 'a@b.co' })).toMatch(/package/i);
    expect(validateTeaserInput({ plan: PACK_OPTIONS[0], email: 'bad-email' })).toMatch(/email/i);
    expect(
      validateTeaserInput({ plan: PACK_OPTIONS[0], email: 'hi@acme.io', projectUrl: 'ftp://acme.io' }),
    ).toMatch(/url/i);

    const spy = vi.fn();
    const res = await submitTeaserLead(
      { plan: PACK_OPTIONS[0], email: 'invalid', paymentMethod: 'wise' },
      spy as unknown as typeof fetch,
    );
    expect(res.ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('submits valid booking to growth-leads-api and verifies 201 + LD ref format', async () => {
    const spy = vi.fn(async () => ({
      status: 201,
      json: async () => ({
        ok: true,
        ref: 'LD-20270101-AB12CD',
        receivedAt: '2027-01-01T06:00:00Z',
        paymentOptions: { wiseToAlipayCny: 'Wise -> Alipay CNY (Services)' },
      }),
    }));

    const res = await submitTeaserLead(
      {
        company: 'Chorus Review',
        plan: PACK_OPTIONS[0],
        email: 'Founder@Chorus.io',
        projectUrl: 'https://buildwithchorus.com/review?utm=hn',
        paymentMethod: 'wise',
        notes: 'Launch Tuesday',
        pageUrl: 'https://sunxiuguo.github.io/reelforge/teasers/chorus-review.html?ref=1',
      },
      spy as unknown as typeof fetch,
    );

    expect(res.ok).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(LEADS_API_ENDPOINT);
    const body = JSON.parse(String(init.body));
    expect(body.product).toBe('reelforge');
    expect(body.company).toBe('Chorus Review');
    expect(body.email).toBe('founder@chorus.io');
    expect(body.projectUrl).toBe('https://buildwithchorus.com/review');
    expect(body.pageUrl).toBe('https://sunxiuguo.github.io/reelforge/teasers/chorus-review.html');
    expect(body.paymentMethod).toBe('wise');
    if (res.ok) {
      expect(res.ref).toBe('LD-20270101-AB12CD');
      expect(railExplanation('wise', res.paymentOptions, res.ref)).toContain('Wise -> Alipay CNY');
      expect(buildTeaserSummary(res.payload, res.ref)).toContain('LD-20270101-AB12CD');
    }
  });

  it('preserves timeout / uncertain warning when HTTP 201 body read aborts or is unreadable (Astra P1 regression)', async () => {
    // 1) Real AbortController timer fires while reading HTTP 201 body
    const slowBodyFetch = vi.fn(async (_url: string, init?: RequestInit) => ({
      status: 201,
      json: () =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('body read aborted'), { name: 'AbortError' }));
          });
        }),
    }));
    const abortRes = await submitTeaserLead(
      { plan: PACK_OPTIONS[0], email: 'hi@delivrie.io', paymentMethod: 'wise' },
      slowBodyFetch as unknown as typeof fetch,
      25,
    );
    expect(abortRes.ok).toBe(false);
    if (!abortRes.ok) {
      expect(abortRes.kind).toBe('timeout');
      expect(abortRes.error).toMatch(/may already have been logged/i);
      expect(abortRes.error).not.toMatch(/Could not record request \(HTTP 201\)/i);
    }

    // 2) HTTP 201 with malformed/truncated JSON body -> uncertain warning (never encourage blind retry)
    const badJson201 = vi.fn(async () => ({
      status: 201,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    }));
    const uncertainRes = await submitTeaserLead(
      { plan: PACK_OPTIONS[0], email: 'hi@delivrie.io', paymentMethod: 'upwork' },
      badJson201 as unknown as typeof fetch,
    );
    expect(uncertainRes.ok).toBe(false);
    if (!uncertainRes.ok) {
      expect(uncertainRes.kind).toBe('uncertain');
      expect(uncertainRes.error).toMatch(/may already have been logged/i);
    }

    // 3) HTTP 200 honeypot or non-201 error -> server error
    const fake200 = vi.fn(async () => ({
      status: 200,
      json: async () => ({ ok: true, ref: 'LD-RECEIVED' }),
    }));
    const badRes = await submitTeaserLead(
      { plan: PACK_OPTIONS[0], email: 'hi@delivrie.io', paymentMethod: 'upwork' },
      fake200 as unknown as typeof fetch,
    );
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.kind).toBe('server');
    }
  });

  it('verifies all 3 live teaser pages wire shared booking assets, MP4s, noindex, favicon, WCAG accents, and encoded mailto', () => {
    expect(fs.existsSync(path.join(TEASERS_DIR, 'teaser-booking.css'))).toBe(true);
    expect(fs.existsSync(path.join(TEASERS_DIR, 'teaser-booking.js'))).toBe(true);

    for (const page of TEASER_PAGES) {
      const html = fs.readFileSync(path.join(TEASERS_DIR, page.file), 'utf-8');
      expect(fs.existsSync(path.join(TEASERS_DIR, page.mp4))).toBe(true);
      expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
      expect(html).toContain('<link rel="icon" href="data:," />');
      expect(html).toContain('href="./teaser-booking.css"');
      expect(html).toContain('<script type="module" src="./teaser-booking.js"></script>');
      expect(html).toContain(`data-company="${page.company}"`);
      expect(html).toContain(`--accent: ${page.accent}`);
      expect(html).toContain('data-rf-book-open');
      expect(html).toContain(`src="./${page.mp4}"`);
      const mailtos = html.match(/href="mailto:[^"]+"/g) ?? [];
      expect(mailtos.length).toBeGreaterThan(0);
      for (const href of mailtos) {
        expect(href).not.toContain(' ');
      }
    }
  });

  it('preserves unseen uncertain-201 warning and submitted 72h SLA across close/reopen while in-flight', async () => {
    class MockEl extends EventTarget {
      value = '';
      defaultValue = '';
      textContent = '';
      href = '';
      disabled = false;
      open = false;
      tabIndex = 0;
      className = '';
      id = '';
      style: Record<string, string> = {};
      classes = new Set<string>();
      children: MockEl[] = [];
      attrs: Record<string, string> = {};
      classList = {
        add: (c: string) => this.classes.add(c),
        remove: (c: string) => this.classes.delete(c),
        contains: (c: string) => this.classes.has(c),
      };
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
      }
      getAttribute(k: string) {
        return this.attrs[k] ?? null;
      }
      appendChild(child: MockEl) {
        this.children.push(child);
        return child;
      }
      focus() {}
      showModal() {
        this.open = true;
      }
      close() {
        this.open = false;
      }
      reset() {
        for (const el of Object.values(els)) {
          if (el !== els['#rfBookPack']) el.value = el.defaultValue;
        }
      }
      querySelector(sel: string) {
        return (els[sel] ??= new MockEl());
      }
    }

    let els: Record<string, MockEl> = {};
    const makeDoc = () => {
      els = {};
      const root = new MockEl();
      root.setAttribute('data-company', 'Chorus Review');
      root.setAttribute('data-project-url', 'https://buildwithchorus.com/review');
      root.setAttribute('data-default-pack', PACK_OPTIONS[0]);
      const body = new MockEl();
      return {
        body,
        activeElement: null,
        createElement: () => new MockEl(),
        querySelector: (sel: string) => (sel === 'main[data-company]' ? root : null),
        getElementById: () => null,
        querySelectorAll: () => [],
      } as unknown as Document;
    };

    // Case 1: close while in-flight, settle with unreadable HTTP 201 -> reopen must retain warning & mailto
    let resolvePending!: (v: unknown) => void;
    const doc1 = makeDoc();
    const ctrl1 = initTeaserBooking(
      doc1,
      (() => new Promise((r) => { resolvePending = r; })) as unknown as typeof fetch,
    );
    expect(ctrl1).not.toBeNull();
    ctrl1!.openModal();
    els['#rfBookEmail'].value = 'founder@chorus.io';
    els['#rfBookPack'].value = PACK_OPTIONS[2];
    els['#rfBookForm'].dispatchEvent(new Event('submit'));
    expect(els['#rfBookFields'].disabled).toBe(true);
    ctrl1!.closeModal();
    resolvePending({ status: 201, json: async () => ({}) });
    await new Promise((r) => setTimeout(r, 10));
    ctrl1!.openModal();
    expect(els['#rfBookError'].classes.has('is-visible')).toBe(true);
    expect(els['#rfBookError'].textContent).toMatch(/may already have been logged/i);
    expect(els['#rfBookFallback'].classes.has('is-visible')).toBe(true);
    expect(els['#rfBookMailto'].href).toContain('founder%40chorus.io');

    // Case 2: submit 72h pack, close while in-flight, settle 201 valid -> reopen shows Ref + 72h SLA
    const doc2 = makeDoc();
    const ctrl2 = initTeaserBooking(
      doc2,
      (() => new Promise((r) => { resolvePending = r; })) as unknown as typeof fetch,
    );
    ctrl2!.openModal();
    els['#rfBookEmail'].value = 'founder@chorus.io';
    els['#rfBookPack'].value = PACK_OPTIONS[2];
    els['#rfBookPack'].dispatchEvent(new Event('change'));
    expect(els['#rfBookSub'].textContent).toContain('72h delivery');
    expect(els['#rfBookSubmit'].textContent).toContain('72h');
    els['#rfBookForm'].dispatchEvent(new Event('submit'));
    ctrl2!.closeModal();
    resolvePending({
      status: 201,
      json: async () => ({ ok: true, ref: 'LD-20270101-AA55CC', message: 'Logged.' }),
    });
    await new Promise((r) => setTimeout(r, 10));
    ctrl2!.openModal();
    expect(els['#rfBookSuccess'].classes.has('is-visible')).toBe(true);
    expect(els['#rfBookRefCode'].textContent).toBe('LD-20270101-AA55CC');
    expect(els['#rfBookSub'].textContent).toContain('72h delivery');
  });
});

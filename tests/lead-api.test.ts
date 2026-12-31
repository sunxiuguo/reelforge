import { describe, expect, it, vi } from 'vitest';
import {
  formatReelForgeSummary,
  sanitizePageUrl,
  submitReelForgeLead,
  validateReelForgeLead,
} from '../src/engine/lead-api.ts';

describe('ReelForge lead intake API client', () => {
  it('validates email before posting', async () => {
    expect(validateReelForgeLead({ plan: 'Launch Hero Pack ($299)', email: 'bad' })).toMatch(/email/i);
    const spy = vi.fn();
    const res = await submitReelForgeLead(
      { product: 'reelforge', plan: 'Launch Hero Pack ($299)', email: 'bad', paymentMethod: 'usd-invoice' },
      spy as unknown as typeof fetch,
    );
    expect(res.ok).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });

  it('submits sprint booking and returns reference ID', async () => {
    const spy = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({
        ok: true,
        ref: 'LD-20261231-AA4402',
        receivedAt: '2026-12-31T16:00:00Z',
      }),
    }));
    const res = await submitReelForgeLead(
      {
        product: 'reelforge',
        plan: '4-Ratio Full Launch Pack ($599 / ¥3,999)',
        email: 'Maker@Product.io',
        projectUrl: 'https://product.io',
        paymentMethod: 'afdian-cny',
        notes: 'Product Hunt launch Jan 10',
        pageUrl: 'https://sunxiuguo.github.io/reelforge/?utm=1#launch-sprint',
      },
      spy as unknown as typeof fetch,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.ref).toBe('LD-20261231-AA4402');
    const body = JSON.parse(String((spy.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.product).toBe('reelforge');
    expect(body.email).toBe('maker@product.io');
    expect(body.pageUrl).toBe('https://sunxiuguo.github.io/reelforge/');
    expect(sanitizePageUrl('not-a-url')).toBe('');
  });

  it('rejects non-201 or fake ref responses', async () => {
    const spy = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ref: 'LD-RECEIVED' }),
    }));
    const res = await submitReelForgeLead(
      { product: 'reelforge', plan: 'Launch Hero Pack ($299)', email: 'hi@saas.co', paymentMethod: 'usd-invoice' },
      spy as unknown as typeof fetch,
    );
    expect(res.ok).toBe(false);
  });

  it('handles offline fallback cleanly', async () => {
    const spy = vi.fn(async () => {
      throw new Error('offline');
    });
    const payload = {
      product: 'reelforge' as const,
      plan: 'Launch Hero Pack ($299)',
      email: 'hi@saas.co',
      paymentMethod: 'usd-invoice' as const,
    };
    const res = await submitReelForgeLead(payload, spy as unknown as typeof fetch);
    expect(res.ok).toBe(false);
    expect(formatReelForgeSummary(payload, 'LD-20261231-RF4402')).toContain('LD-20261231-RF4402');
  });
});

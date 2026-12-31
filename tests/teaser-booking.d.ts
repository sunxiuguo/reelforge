declare module '*/teaser-booking.js' {
  export const LEADS_API_ENDPOINT: string;
  export const AFDIAN_PAY_URL: string;
  export const DIRECT_CONTACT_EMAIL: string;
  export const REQUEST_TIMEOUT_MS: number;
  export const PACK_OPTIONS: readonly string[];

  export interface TeaserLeadInput {
    company?: string;
    plan: string;
    email: string;
    projectUrl?: string;
    paymentMethod?: string;
    notes?: string;
    pageUrl?: string;
    website_hp?: string;
  }

  export interface TeaserLeadPayload {
    product: 'reelforge';
    plan: string;
    email: string;
    company: string;
    projectUrl: string;
    paymentMethod: string;
    notes: string;
    pageUrl: string;
    website_hp: string;
  }

  export type TeaserLeadResult =
    | {
        ok: true;
        ref: string;
        receivedAt: string;
        message: string;
        paymentOptions: Record<string, unknown>;
        payload: TeaserLeadPayload;
      }
      | {
        ok: false;
        kind: 'validation' | 'server' | 'timeout' | 'network' | 'uncertain';
        error: string;
        payload?: TeaserLeadPayload;
      };

  export function getPackSla(plan: unknown): '48h' | '72h';
  export function sanitizeHttpUrl(raw: unknown, allowBareDomain?: boolean): string;
  export function validateTeaserInput(input: Partial<TeaserLeadInput>): string | null;
  export function buildTeaserSummary(payload: Partial<TeaserLeadPayload>, ref?: string): string;
  export function railExplanation(
    method: string,
    paymentOptions?: Record<string, unknown>,
    ref?: string,
  ): string;
  export function submitTeaserLead(
    input: TeaserLeadInput,
    fetchImpl?: typeof fetch,
    timeoutMs?: number,
  ): Promise<TeaserLeadResult>;
  export function initTeaserBooking(
    doc?: Document,
    fetchImpl?: typeof fetch,
  ): {
    dialog: HTMLDialogElement;
    openModal: (trigger?: Element | null) => void;
    closeModal: () => void;
  } | null;
}

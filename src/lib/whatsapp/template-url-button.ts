/**
 * Helpers for Meta template URL buttons that use a dynamic {{1}} suffix.
 *
 * Meta only allows the variable at the end of the approved base URL, e.g.
 *   https://shop.example/{{1}}
 * At send time we supply the suffix that replaces {{1}}.
 */

import type { TemplateButton } from '@/types';
import { extractVariableIndices } from './template-validators';

/**
 * Derive the {{1}} suffix for a URL button from a full destination URL.
 * Returns null when the button URL has no variable (static CTA).
 */
export function urlButtonSuffix(
  buttonUrlTemplate: string,
  fullUrl: string,
): string | null {
  if (extractVariableIndices(buttonUrlTemplate).length === 0) return null;

  const marker = '{{1}}';
  const idx = buttonUrlTemplate.indexOf(marker);
  if (idx < 0) return null;

  const prefix = buttonUrlTemplate.slice(0, idx);
  const trimmed = fullUrl.trim();
  if (!trimmed) return null;

  if (prefix && trimmed.startsWith(prefix)) {
    return trimmed.slice(prefix.length);
  }

  // Domain in the template may differ from the live checkout host —
  // fall back to path + query so send still succeeds; merchant must
  // align the approved base domain for the button to open correctly.
  try {
    const u = new URL(trimmed);
    return `${u.pathname.replace(/^\//, '')}${u.search}${u.hash}`;
  } catch {
    return trimmed;
  }
}

/**
 * Build `buttonParams` for every URL button that uses {{1}}, keyed by
 * index in the template's buttons array (Meta's button index).
 */
export function buttonParamsForDynamicUrls(
  buttons: TemplateButton[] | null | undefined,
  fullUrl: string,
): Record<number, string> {
  const out: Record<number, string> = {};
  if (!buttons?.length || !fullUrl.trim()) return out;

  buttons.forEach((button, index) => {
    if (button.type !== 'URL') return;
    const suffix = urlButtonSuffix(button.url, fullUrl);
    if (suffix != null && suffix.length > 0) {
      out[index] = suffix;
    }
  });

  return out;
}

/**
 * Fill COPY_CODE button params with a per-send value (e.g. India Post
 * tracking). Meta sends this as `coupon_code` at send time.
 */
export function buttonParamsForCopyCode(
  buttons: TemplateButton[] | null | undefined,
  code: string,
): Record<number, string> {
  const out: Record<number, string> = {};
  const trimmed = code.trim();
  if (!buttons?.length || !trimmed) return out;
  if (/^https?:\/\//i.test(trimmed)) return out;

  buttons.forEach((button, index) => {
    if (button.type === 'COPY_CODE') {
      out[index] = trimmed;
    }
  });

  return out;
}

/** Snapshot of template CTAs for inbox display (resolved URLs). */
export type TemplateCtaButton =
  | { type: 'URL'; text: string; url: string }
  | { type: 'PHONE_NUMBER'; text: string; phone_number: string }
  | { type: 'QUICK_REPLY'; text: string }
  | { type: 'COPY_CODE'; text: string; code?: string };

export type TemplateCtaPayload = {
  kind: 'template_cta';
  buttons: TemplateCtaButton[];
};

/**
 * Resolve template buttons for inbox display using send-time buttonParams.
 * Dynamic URL buttons become absolute (or /l/…) links agents can open.
 */
export function resolveTemplateButtonsForDisplay(
  buttons: TemplateButton[] | null | undefined,
  buttonParams?: Record<number, string> | null,
): TemplateCtaButton[] {
  if (!buttons?.length) return [];

  return buttons.map((button, index) => {
    if (button.type === 'URL') {
      const suffix = buttonParams?.[index];
      let url = button.url;
      if (
        suffix != null &&
        suffix.length > 0 &&
        extractVariableIndices(button.url).length > 0
      ) {
        url = button.url.replace('{{1}}', suffix);
      }
      return { type: 'URL' as const, text: button.text, url };
    }
    if (button.type === 'PHONE_NUMBER') {
      return {
        type: 'PHONE_NUMBER' as const,
        text: button.text,
        phone_number: button.phone_number,
      };
    }
    if (button.type === 'COPY_CODE') {
      return {
        type: 'COPY_CODE' as const,
        text: button.text,
        code: buttonParams?.[index]?.trim() || button.example,
      };
    }
    return { type: 'QUICK_REPLY' as const, text: button.text };
  });
}

export function isTemplateCtaPayload(
  value: unknown,
): value is TemplateCtaPayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as { kind?: unknown; buttons?: unknown };
  return v.kind === 'template_cta' && Array.isArray(v.buttons);
}

import type { Language } from '../types/menu';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Converts Arabic-Indic / Persian numerals to Western ASCII digits.
 */
export function toWesternDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => {
    const arIdx = ARABIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) return String(arIdx);
    const faIdx = PERSIAN_DIGITS.indexOf(ch);
    if (faIdx !== -1) return String(faIdx);
    return ch;
  });
}

/**
 * Validates and normalizes Saudi mobile numbers to 10-digit `05XXXXXXXX` format.
 * Accepts `05XXXXXXXX`, `+9665XXXXXXXX`, `9665XXXXXXXX`, `009665XXXXXXXX`,
 * with spaces, hyphens, or Arabic-Indic digits.
 * Returns null if invalid.
 */
export function normalizeSaudiPhone(raw: string): string | null {
  const digitsOnly = toWesternDigits(raw).replace(/[\s\-().+]/g, '');
  if (!digitsOnly) return null;

  let local = digitsOnly;
  if (local.startsWith('00966') && local.length === 14) {
    local = `0${local.slice(5)}`;
  } else if (local.startsWith('966') && local.length === 12) {
    local = `0${local.slice(3)}`;
  }

  if (/^05\d{8}$/.test(local)) {
    return local;
  }
  return null;
}

/**
 * Builds an international wa.me link for a Saudi or international phone number.
 */
export function buildWhatsAppUrl(rawPhone: string, prefillText?: string): string {
  const normalized = normalizeSaudiPhone(rawPhone);
  let digits = normalized ? `966${normalized.slice(1)}` : toWesternDigits(rawPhone).replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!digits) return '';
  const base = `https://wa.me/${digits}`;
  return prefillText ? `${base}?text=${encodeURIComponent(prefillText)}` : base;
}

/**
 * Cleans legacy `20 oz / 26 oz` food labels into customer-friendly weights or piece counts,
 * while preserving any custom admin-entered size label.
 */
export function formatFoodSizeLabel(
  productId: string,
  size: 'small' | 'large',
  rawLabel: string | undefined,
  lang: Language
): string {
  const trimmed = (rawLabel ?? '').trim();
  const isLegacyOz =
    !trimmed ||
    /^20\s*oz$/i.test(trimmed) ||
    /^26\s*oz$/i.test(trimmed) ||
    /oz/i.test(trimmed);

  if (!isLegacyOz) {
    return trimmed;
  }

  if (productId === 'prod_snack_pancake') {
    if (size === 'large') return lang === 'ar' ? '12 قطعة' : '12 pcs';
    return lang === 'ar' ? '8 قطع' : '8 pcs';
  }
  if (productId === 'prod_snack_fries') {
    if (size === 'large') return lang === 'ar' ? '~220 جم' : '~220 g';
    return lang === 'ar' ? '~150 جم' : '~150 g';
  }
  if (productId === 'prod_snack_lahoh') {
    if (size === 'large') return lang === 'ar' ? '~250 جم' : '~250 g';
    return lang === 'ar' ? '~180 جم' : '~180 g';
  }

  return size === 'large'
    ? lang === 'ar'
      ? '~250 جم'
      : '~250 g'
    : lang === 'ar'
    ? '~180 جم'
    : '~180 g';
}

/**
 * Normalizes mixed-direction descriptions and legacy `(500 مل).` / `20 oz` text
 * so RTL paragraphs never render garbled parentheses like `(مل500.)`.
 */
export function formatMenuDescription(
  text: string,
  lang: Language,
  productId?: string
): string {
  if (!text) return '';

  let result = text;

  // Replace confusing oz labels in legacy DB descriptions for food items
  if (productId === 'prod_snack_pancake') {
    result = result
      .replace(/\(20\s*oz\)/gi, lang === 'ar' ? '(8 قطع)' : '(8 pcs)')
      .replace(/\(26\s*oz\)/gi, lang === 'ar' ? '(12 قطعة)' : '(12 pcs)');
  } else if (productId === 'prod_snack_fries') {
    result = result
      .replace(/\(20\s*oz\)/gi, lang === 'ar' ? '(~150 جم)' : '(~150 g)')
      .replace(/\(26\s*oz\)/gi, lang === 'ar' ? '(~220 جم)' : '(~220 g)');
  } else if (productId === 'prod_snack_lahoh') {
    result = result
      .replace(/\(20\s*oz\)/gi, lang === 'ar' ? '(~180 جم)' : '(~180 g)')
      .replace(/\(26\s*oz\)/gi, lang === 'ar' ? '(~250 جم)' : '(~250 g)');
  } else {
    result = result.replace(/\(20\s*oz\s*\/\s*26\s*oz\)/gi, lang === 'ar' ? '(حجم صغير / كبير)' : '(Small / Large)');
  }

  if (lang === 'ar') {
    // Fix legacy "(500 مل)." -> "— حجم 500 مل" to prevent RTL bidi parenthesis+period inversion "(مل500.)"
    result = result.replace(/\s*\(\s*(\d+)\s*مل\s*\)\s*\.?/g, ' — \u2067حجم \u2066$1\u2069 مل\u2069');
    // Isolate remaining "(... مل ...)" or "(... جم)" or "(... قطعة)" cleanly in RTL
    result = result.replace(/(\d+)\s*(مل|جم|قطعة|قطع)/g, '\u2066$1\u2069 $2');
    // Isolate order numbers like #110
    result = result.replace(/#(\d+)/g, '\u2066#$1\u2069');
  }

  return result;
}

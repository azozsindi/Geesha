import type { Language, MenuProduct } from '../types/menu';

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
 * Masks the middle digits of a Saudi phone number for customer-facing privacy
 * (e.g. `0551232821` -> `05••••2821`).
 */
export function maskSaudiPhone(phone: string): string {
  const normalized = normalizeSaudiPhone(phone);
  if (normalized) {
    return `${normalized.slice(0, 2)}••••${normalized.slice(-4)}`;
  }
  const clean = phone.trim();
  if (clean.length <= 6) return clean;
  return `${clean.slice(0, 2)}••••${clean.slice(-4)}`;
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
 * Normalizes Arabic spelling typos & strips internal numbering prefixes from menu item/modifier names
 * so even existing saved Redis records display cleanly.
 */
export function normalizeMenuText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/موهيتو\s+انريجي/g, 'موهيتو إنرجي')
    .replace(/انريجي/g, 'إنرجي')
    .replace(/شوكولاته/g, 'شوكولاتة')
    .replace(/كاتشاب/g, 'كاتشب')
    .replace(/كوب\s+قيشا\s+السيقنتشر/g, 'قيشا سيجنتشر')
    .replace(/كوب\s+السيقنتشر/g, 'قيشا سيجنتشر')
    .replace(/كوب\s+قيشا/g, 'قيشا سيجنتشر')
    .replace(/Geesha(?:'|’)?s\s+Cup/gi, "GEESHA'S SIGNATURE")
    .replace(/\bGeesha\s+Cup\b/gi, "GEESHA'S SIGNATURE")
    .replace(/\bSignature\s+Cup\b/gi, "GEESHA'S SIGNATURE");
}

export function normalizeCampaignLabel(raw: string | undefined | null): string {
  const clean = (raw || '').trim();
  if (
    !clean ||
    clean === 'سعر إطلاق خاص' ||
    clean === 'سعر خاص للافتتاح' ||
    /^special launch price$/i.test(clean)
  ) {
    return 'عرض الافتتاح | OPENING SPECIAL';
  }
  return clean;
}

/**
 * Cleans sauce / modifier / product display names: removes leading internal numbering
 * (e.g. "1 صوص شوكولاته") and trailing "(60 ml)" while fixing spelling.
 */
export function formatDisplayName(raw: string): string {
  if (!raw) return '';
  return normalizeMenuText(
    raw
      .replace(/^\s*\d+\s*[\-–—.)]?\s+/, '')
      .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
      .trim()
  );
}

/**
 * Unifies English category title casing so legacy ALL-CAPS names (SIGNATURE, BEVERAGES,
 * BITES, EXTRAS) match Title Case ("Geesha’s Daily Special") consistently across the app.
 */
export function normalizeEnglishCategoryName(raw: string): string {
  const trimmed = normalizeMenuText(raw ?? '').trim();
  if (!trimmed) return '';
  if (/^signature$/i.test(trimmed) || /^geesha(?:'|’)?s\s+signature$/i.test(trimmed)) {
    return "GEESHA'S SIGNATURE";
  }
  if (/^[A-Z0-9\s&'’\-/]+$/.test(trimmed) && /[A-Z]{2,}/.test(trimmed)) {
    return trimmed
      .toLowerCase()
      .replace(/(^|[\s\-/])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return trimmed;
}

/**
 * Formats category titles cleanly for the active UI language.
 */
export function formatCategoryName(raw: string, lang: Language): string {
  if (!raw) return '';
  if (lang === 'en') {
    return normalizeEnglishCategoryName(raw);
  }
  return normalizeMenuText(raw).trim();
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
    if (lang === 'en') {
      return trimmed
        .replace(/جم/g, 'g')
        .replace(/قطعة|قطع/g, 'pcs');
    }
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
 * Returns a clean, unified portion/volume label for a single-size product
 * (grams/pieces for food, ml for drinks, cup + bowl for Signature Cup).
 */
export function formatProductPortion(product: MenuProduct, lang: Language): string {
  if (product.id === 'prod_signature') {
    return lang === 'ar' ? '700 مل + صحن' : '700 ml + Bowl';
  }
  if (product.id === 'prod_special_cheesecake') {
    return lang === 'ar' ? 'قطعة (~180 جم)' : '1 slice (~180 g)';
  }
  if (product.largePrice !== null && product.largePrice !== undefined) {
    const small = formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang);
    const large = formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang);
    return `${small} / ${large}`;
  }
  if (product.volumeMl !== null) {
    return `${product.volumeApprox ? '~' : ''}${product.volumeMl} ${lang === 'ar' ? 'مل' : 'ml'}`;
  }
  if (product.smallSizeLabel?.trim()) {
    return product.smallSizeLabel.trim();
  }
  return '';
}

/**
 * Normalizes mixed-direction descriptions, legacy `20 oz / 26 oz`, colloquial `الكاسة`,
 * liquid `350 مل` on cheesecake or Bites category subtitle, spelling typos, and missing colon spaces.
 */
export function formatMenuDescription(
  text: string,
  lang: Language,
  productId?: string
): string {
  if (!text) return '';

  let result = normalizeMenuText(text);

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
  } else if (productId === 'prod_special_cheesecake') {
    const sliceReplacement = lang === 'ar' ? '— قطعة (~180 جم)' : '— 1 slice (~180 g)';
    result = result
      // Remove legacy "cup" / "كوب" wording since cheesecake is served as a slice, not a cup
      .replace(/\bcheesecake\s+cup\b/gi, 'cheesecake')
      .replace(/كوب\s+تشيز\s+كيك/g, 'تشيز كيك')
      // Match parenthesized (350 ml) / (350 مل) or malformed "(— 1 slice..." FIRST before bare 350 ml
      .replace(/\s*\(\s*(?:—\s*)?(?:بحجم\s*|حجم\s*)?350\s*(?:مل|ml)\s*\)?\.?/gi, ` ${sliceReplacement}`)
      .replace(/\s*\(\s*—\s*1\s*slice(?:\s*\(~?180\s*g\))?\s*\)?\.?/gi, ` ${sliceReplacement}`)
      .replace(/\s*(?:—\s*)?(?:بحجم|حجم)\s*350\s*مل\.?/g, ` ${sliceReplacement}`)
      .replace(/\s*(?:—\s*)?350\s*ml\.?/gi, ` ${sliceReplacement}`)
      .replace(/\s*\(\s*—\s*/g, ' — ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  } else if (productId === 'cat_snacks') {
    // Never attach cheesecake's legacy 350 ml volume to the whole Bites category header
    result = result
      .replace(/\s*(?:—\s*حجم\s*350\s*مل|\(\s*350\s*(?:مل|ml)\s*\)|—\s*350\s*ml)/gi, '')
      .replace(/\(20\s*oz\s*\/\s*26\s*oz\)/gi, lang === 'ar' ? '(صغير / كبير)' : '(Small / Large)')
      .trim();
  } else {
    result = result.replace(/\(20\s*oz\s*\/\s*26\s*oz\)/gi, lang === 'ar' ? '(صغير / كبير)' : '(Small / Large)');
  }

  // Clean colloquial Signature "الكاسة 700 مل / الصحن 500 مل" and remove "كوب" / "Cup" wording
  if (lang === 'ar') {
    result = result
      .replace(/الكاسة\s*700\s*مل\s*[/·]\s*الصحن\s*500\s*مل/g, '700 مل + صحن')
      .replace(/كوب\s*700\s*مل\s*\+\s*صحن/g, '700 مل + صحن')
      .replace(/الكوب\s*:/g, 'المشروب:');
  } else {
    result = result
      .replace(/700\s*ml\s*Cup\s*[/·]\s*500\s*ml\s*Bowl/gi, '700 ml + Bowl')
      .replace(/700\s*ml\s*Cup\s*\+\s*Bowl/gi, '700 ml + Bowl')
      .replace(/Sauce\s+Cups\s*\(60\s*ml\)\s*[—–-]\s*3\s*SAR\s*per\s*cup/gi, 'Sauces (60 ml) — 3 SAR each')
      .replace(/\bSauce\s+Cups\b/gi, 'Sauces')
      .replace(/\bper\s+cup\b/gi, 'each')
      .replace(/Cup\s*:/g, 'Drink:');
  }

  // Strip redundant "500 مل" / "500 ml" from drink descriptions since drink cards already show 500 ml in the portion badge
  if (productId && productId.startsWith('prod_drink_')) {
    result = result
      // Handle "(500 مل — يحتوي على الكافيين)." or "(500 ml — contains caffeine)." cleanly
      .replace(
        /\s*\(\s*(?:بحجم\s*|حجم\s*)?500\s*(?:مل|ml)\s*[—–\-·]\s*([^)]+)\)\.?/gi,
        ' · $1'
      )
      // Handle standalone "(500 مل)." or "(500 ml)."
      .replace(/\s*\(\s*(?:بحجم\s*|حجم\s*)?500\s*(?:مل|ml)\s*\)\.?/gi, '')
      // Handle "— حجم 500 مل" / "— 500 ml" (Unicode-safe boundary since \b is ASCII-only)
      .replace(/\s*(?:[—–\-]\s*)?(?:بحجم\s*|حجم\s*)?500\s*(?:مل|ml)(?=$|[\s.،·)؛])/gi, '')
      .replace(/\s*·\s*·\s*/g, ' · ')
      .replace(/^\s*·\s*|\s*·\s*$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  // Ensure a space after colons when followed by text (not URLs or time like 4:00)
  result = result.replace(/:(?=[^\s/\d])/g, ': ');

  if (lang === 'ar') {
    // Fix legacy "(500 مل)." -> "— حجم 500 مل" to prevent RTL bidi parenthesis+period inversion "(مل500.)"
    result = result.replace(/\s*\(\s*(\d+)\s*مل\s*\)\s*\.?/g, ' — \u2067حجم \u2066$1\u2069 مل\u2069');
    // Deduplicate accidental repeated "— حجم 500 مل"
    result = result.replace(/(\s*—\s*\u2067?حجم\s*\u2066?\d+\u2069?\s*مل\u2069?){2,}/g, '$1');
    // Isolate remaining "(... مل ...)" or "(... جم)" or "(... قطعة)" cleanly in RTL
    result = result.replace(/(\d+)\s*(مل|جم|قطعة|قطع)/g, '\u2066$1\u2069 $2');
    // Isolate order numbers like #110
    result = result.replace(/#(\d+)/g, '\u2066#$1\u2069');
  }

  return result;
}

/**
 * Computes YYYY-MM-DD in Saudi Arabia Standard Time (Asia/Riyadh, UTC+3)
 * so sales reports ("Today", "Yesterday", "Last 7 Days") always match local store dates
 * regardless of the viewer's device timezone.
 */
export function getRiyadhDayKey(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    const riyadhMs = date.getTime() + 3 * 60 * 60 * 1000;
    const d = new Date(riyadhMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

/**
 * Checks whether a stored location string is empty or just the old generic country placeholder.
 */
export function isPlaceholderLocation(text: string | undefined | null): boolean {
  const clean = (text || '').trim();
  if (!clean) return true;
  return (
    clean === 'عربة قيشا بايتز — المملكة العربية السعودية' ||
    clean.toLowerCase() === "geesha's bite food truck — saudi arabia"
  );
}

/**
 * Normalizes Arabic & English text for forgiving customer menu search:
 * strips diacritics/tatweel, unifies hamza variants (أ إ آ -> ا), taa marbuta (ة -> ه),
 * alif maqsura (ى -> ي), and collapses whitespace/punctuation.
 */
export function normalizeArabicSearch(raw: string): string {
  if (!raw) return '';
  return toWesternDigits(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemArabicToken(token: string): string {
  let t = token;
  if (t.length >= 4 && t.startsWith('ال')) {
    t = t.slice(2);
  }
  if (t.length >= 4 && t.endsWith('ه')) {
    t = t.slice(0, -1);
  }
  return t;
}

const MENU_SEARCH_SYNONYMS: Record<string, string[]> = {
  كيك: ['تشيز', 'بان', 'cheesecake', 'pancake'],
  كيكه: ['كيك', 'تشيز', 'بان', 'cheesecake', 'pancake'],
  حلا: ['تشيز', 'بان', 'شوكولاته', 'فراوله', 'cheesecake', 'pancake'],
  حلي: ['تشيز', 'بان', 'شوكولاته', 'فراوله', 'cheesecake', 'pancake'],
  بطاطا: ['بطاطس', 'fries'],
  بطاط: ['بطاطس', 'fries'],
  فرايز: ['بطاطس', 'fries'],
  كركديه: ['كركديه', 'كركدي', 'hibiscus'],
  كركدي: ['كركديه', 'hibiscus'],
  طاقه: ['انرجي', 'موهيتو', 'energy', 'mojito'],
  انرجي: ['موهيتو', 'انرجي', 'energy', 'mojito'],
  شاي: ['شاي', 'شاهي', 'ايس', 'تي', 'tea', 'karak'],
  شاهي: ['شاي', 'شاهي', 'ايس', 'تي', 'tea', 'karak'],
  كرك: ['كرك', 'karak'],
  عدني: ['عدني', 'كرك', 'karak', 'adeni'],
  karak: ['karak', 'كرك'],
  shahi: ['شاي', 'شاهي', 'karak', 'tea'],
  ايس: ['ايس', 'تي', 'iced'],
  ثوم: ['ثوميه', 'garlic'],
  حار: ['شطه', 'حار', 'chili', 'hot', 'spicy'],
  سبايسي: ['شطه', 'حار', 'chili', 'hot', 'spicy'],
  صلصه: ['صوص', 'شطه', 'ثوميه', 'كاتشب', 'حلبه', 'حمر', 'sauce'],
  صوص: ['صوص', 'شطه', 'ثوميه', 'كاتشب', 'حلبه', 'حمر', 'sauce'],
  مالح: ['لحوح', 'بطاطس', 'جبن'],
  موالح: ['لحوح', 'بطاطس', 'جبن'],
};

/**
 * Matches a customer search query against a list of item fields using normalized Arabic/English
 * tokens, lightweight Arabic stemming (ignoring leading "ال" and trailing "ة/ه"), and menu synonyms.
 */
export function matchesMenuSearch(query: string, fields: string[]): boolean {
  const normQuery = normalizeArabicSearch(query);
  if (!normQuery) return true;

  const haystack = normalizeArabicSearch(fields.filter(Boolean).join(' '));
  if (!haystack) return false;
  if (haystack.includes(normQuery)) return true;

  const hayTokens = haystack.split(' ').filter(Boolean);
  const stemmedHayTokens = hayTokens.map(stemArabicToken);
  const stemmedHaystack = stemmedHayTokens.join(' ');

  const queryTokens = normQuery.split(' ').filter(Boolean);
  return queryTokens.every((qt) => {
    if (haystack.includes(qt)) return true;
    const stemmedQt = stemArabicToken(qt);
    if (
      stemmedQt.length >= 2 &&
      (haystack.includes(stemmedQt) || stemmedHaystack.includes(stemmedQt))
    ) {
      return true;
    }
    const synonyms = MENU_SEARCH_SYNONYMS[qt] ?? MENU_SEARCH_SYNONYMS[stemmedQt];
    if (synonyms) {
      return synonyms.some((syn) => {
        const normSyn = normalizeArabicSearch(syn);
        return Boolean(normSyn) && (haystack.includes(normSyn) || stemmedHaystack.includes(normSyn));
      });
    }
    return false;
  });
}

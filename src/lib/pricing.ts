import type {
  CartItem,
  MenuModifier,
  MenuProduct,
  PromoBoardConfig,
} from '../types/menu';

export const DEFAULT_LAUNCH_DISCOUNT_PERCENT = 20;
export const DEFAULT_KEPT_SIGNATURE_PRICE = 24;
export const SIGNATURE_PRODUCT_ID = 'prod_signature';

export const SIGNATURE_BILINGUAL_TITLE = "قيشا سيجنتشر | GEESHA'S SIGNATURE";

export const LAUNCH_CAMPAIGN_LABEL = {
  ar: 'عرض الافتتاح | OPENING SPECIAL',
  en: 'عرض الافتتاح | OPENING SPECIAL',
} as const;

export const KEPT_CAMPAIGN_TAGLINE = {
  ar: 'حبيتوه؟ خلاص ثبّتناه!',
  en: 'YOU LOVED IT. WE KEPT IT.',
} as const;

export interface ResolvedPrice {
  originalPrice: number;
  finalPrice: number;
  discountPercent: number;
  isDiscounted: boolean;
  isKeptPermanentPrice: boolean;
}

export function roundSar(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.max(0, Math.round(amount * 100) / 100);
}

/**
 * Formats SAR cleanly: whole numbers without decimals (24, 30),
 * fractional halalas with 2 digits (11.20, 6.40, 2.40).
 */
export function formatSar(amount: number): string {
  const rounded = roundSar(amount);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function clampDiscountPercent(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_LAUNCH_DISCOUNT_PERCENT;
  return Math.min(90, Math.max(0, Math.round(n)));
}

export function isKeptPriceModeActive(promoBoard?: PromoBoardConfig | null): boolean {
  return promoBoard?.keptPriceModeEnabled === true;
}

export function getActiveLaunchDiscountPercent(promoBoard?: PromoBoardConfig | null): number {
  if (!promoBoard) return 0;
  // When permanent "We Kept It" mode is ON, temporary launch discount does not stack
  if (promoBoard.keptPriceModeEnabled === true) return 0;
  if (promoBoard.launchDiscountEnabled !== true) return 0;
  return clampDiscountPercent(promoBoard.launchDiscountPercent ?? DEFAULT_LAUNCH_DISCOUNT_PERCENT);
}

export function getKeptSignaturePrice(promoBoard?: PromoBoardConfig | null): number {
  const raw = Number(promoBoard?.keptSignaturePrice);
  if (Number.isFinite(raw) && raw > 0 && raw <= 1000) {
    return roundSar(raw);
  }
  return DEFAULT_KEPT_SIGNATURE_PRICE;
}

/**
 * Authoritative price resolver shared between customer UI, cart, and server order creation.
 * - Never mutates product/modifier base prices.
 * - When "ثبّتناه" (keptPriceModeEnabled) is ON: Signature Cup is permanently 24 SAR (no strikethrough),
 *   and all other items remain at their regular base prices.
 * - When Launch Discount (launchDiscountEnabled) is ON: applies the real percentage discount across
 *   EVERY menu item (Signature Cup, Drinks, Bites small/large, Daily Special, and Sauces/Extras).
 */
export function resolveItemPricing(
  rawBasePrice: number,
  promoBoard?: PromoBoardConfig | null,
  options?: { isSignatureCup?: boolean }
): ResolvedPrice {
  const safeBase = roundSar(rawBasePrice);
  const isSig = Boolean(options?.isSignatureCup);

  if (isKeptPriceModeActive(promoBoard)) {
    if (isSig) {
      const keptPrice = getKeptSignaturePrice(promoBoard);
      return {
        originalPrice: keptPrice,
        finalPrice: keptPrice,
        discountPercent: 0,
        isDiscounted: false,
        isKeptPermanentPrice: true,
      };
    }
    return {
      originalPrice: safeBase,
      finalPrice: safeBase,
      discountPercent: 0,
      isDiscounted: false,
      isKeptPermanentPrice: false,
    };
  }

  const pct = getActiveLaunchDiscountPercent(promoBoard);
  if (pct > 0 && safeBase > 0) {
    const finalPrice = roundSar((safeBase * (100 - pct)) / 100);
    return {
      originalPrice: safeBase,
      finalPrice,
      discountPercent: pct,
      isDiscounted: finalPrice < safeBase,
      isKeptPermanentPrice: false,
    };
  }

  return {
    originalPrice: safeBase,
    finalPrice: safeBase,
    discountPercent: 0,
    isDiscounted: false,
    isKeptPermanentPrice: false,
  };
}

/**
 * Re-computes live prices for cart items from the current published catalog & campaign settings,
 * so toggling Launch Discount or "ثبّتناه" in Admin updates existing saved carts immediately.
 */
export function repriceCartItems(
  cart: CartItem[],
  products: MenuProduct[],
  modifiers: MenuModifier[],
  defaultToppingPrice: number,
  promoBoard?: PromoBoardConfig | null
): CartItem[] {
  return cart.map((item) => {
    if (item.kind === 'sauce') {
      const sauce = modifiers.find((m) => m.id === item.itemId && m.type === 'topping');
      const rawPrice = sauce?.price ?? defaultToppingPrice;
      const pricing = resolveItemPricing(rawPrice, promoBoard);
      return {
        ...item,
        unitPrice: pricing.finalPrice,
        originalUnitPrice: pricing.originalPrice,
      };
    }

    const product = products.find((p) => p.id === item.itemId);
    if (!product) {
      return {
        ...item,
        originalUnitPrice: item.originalUnitPrice ?? item.unitPrice,
      };
    }

    const rawBase =
      item.size === 'large'
        ? product.largePrice ?? product.price ?? 0
        : product.price ?? 0;
    const isSig = product.id === SIGNATURE_PRODUCT_ID;
    const basePricing = resolveItemPricing(rawBase, promoBoard, { isSignatureCup: isSig });

    let originalExtrasSum = 0;
    let finalExtrasSum = 0;

    const repricedSauces = item.extraSauces?.map((s) => {
      const mod = modifiers.find((m) => m.id === s.id && m.type === 'topping');
      const rawSaucePrice = mod?.price ?? defaultToppingPrice;
      const sPricing = resolveItemPricing(rawSaucePrice, promoBoard);
      originalExtrasSum += sPricing.originalPrice;
      finalExtrasSum += sPricing.finalPrice;
      return {
        ...s,
        price: sPricing.finalPrice,
        originalPrice: sPricing.originalPrice,
      };
    });

    return {
      ...item,
      extraSauces: repricedSauces,
      unitPrice: roundSar(basePricing.finalPrice + finalExtrasSum),
      originalUnitPrice: roundSar(basePricing.originalPrice + originalExtrasSum),
    };
  });
}

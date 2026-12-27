/**
 * Responsive WebP srcset & sizes resolver for Geesha's Bite menu assets.
 * Guarantees zero upscaling: only widths <= each asset's native resolution are advertised.
 */

const ASSET_WIDTHS: Record<string, number[]> = {
  // High-resolution Signature Cup & 9 combos (native >= 1068px after 4:5 studio framing)
  '/assets/menu/prod_signature.webp': [480, 768, 1024],
  '/assets/menu/combo_hibiscus_fries.webp': [480, 768, 1024],
  '/assets/menu/combo_hibiscus_lahoh.webp': [480, 768, 1024],
  '/assets/menu/combo_hibiscus_pancake.webp': [480, 768, 1024],
  '/assets/menu/combo_mojito_fries.webp': [480, 768, 1024],
  '/assets/menu/combo_mojito_lahoh.webp': [480, 768, 1024],
  '/assets/menu/combo_mojito_pancake.webp': [480, 768, 1024],
  '/assets/menu/combo_iced_tea_fries.webp': [480, 768, 1024],
  '/assets/menu/combo_iced_tea_lahoh.webp': [480, 768, 1024],
  '/assets/menu/combo_iced_tea_pancake.webp': [480, 768, 1024],
  // Branded kraft-box bites (native width 620px — never upscaled above 620px)
  '/assets/menu/prod_snack_fries.webp': [480, 620],
  '/assets/menu/prod_snack_lahoh.webp': [480, 620],
  '/assets/menu/prod_snack_pancake.webp': [480, 620],
  // Branded drink cups & cheesecake (native width 428px — never upscaled above 428px)
  '/assets/menu/prod_drink_hibiscus.webp': [428],
  '/assets/menu/prod_drink_ice_tea.webp': [428],
  '/assets/menu/prod_drink_mojito.webp': [428],
  '/assets/menu/geesha-bite-karak-tea.webp': [480, 576],
  '/assets/menu/prod_special_cheesecake.webp': [428],
};

export type ImageSizesPreset = 'card' | 'modal' | 'thumb' | 'promo';

const SIZES_BY_PRESET: Record<ImageSizesPreset, string> = {
  card: '(max-width: 639px) calc(100vw - 2rem), (max-width: 1023px) calc(50vw - 2rem), 340px',
  modal: '(max-width: 639px) calc(100vw - 2rem), 460px',
  thumb: '96px',
  promo: '(max-width: 639px) 100vw, 320px',
};

export interface ResponsiveImageAttrs {
  src: string;
  srcSet?: string;
  sizes?: string;
}

export function getResponsiveImageProps(
  url: string,
  preset: ImageSizesPreset = 'card'
): ResponsiveImageAttrs {
  const cleanUrl = (url || '').trim();
  const widths = ASSET_WIDTHS[cleanUrl];
  if (!widths || widths.length === 0) {
    return { src: cleanUrl };
  }
  const base = cleanUrl.replace(/\.webp$/, '');
  const srcSet = widths.map((w) => `${base}-${w}.webp ${w}w`).join(', ');
  return {
    src: cleanUrl,
    srcSet,
    sizes: SIZES_BY_PRESET[preset],
  };
}

import { OFFICIAL_LOGO_FALLBACK_PATH, OFFICIAL_LOGO_PATH, type Language } from '../types/menu';

interface BrandLogoProps {
  lang?: Language;
  variant?: 'active' | 'dual';
  heightClass?: string;
  className?: string;
}

/**
 * Renders the official Geesha's Bite transparent wordmark logo (WebP with PNG fallback).
 */
export function BrandLogo({
  heightClass = 'h-11 sm:h-12',
  className = '',
}: BrandLogoProps) {
  return (
    <picture className="inline-flex items-center shrink-0">
      <source srcSet={OFFICIAL_LOGO_PATH} type="image/webp" />
      <img
        src={OFFICIAL_LOGO_FALLBACK_PATH}
        alt="قيشا بايتز | Geesha's Bite"
        width={330}
        height={157}
        decoding="async"
        className={`${heightClass} w-auto object-contain select-none ${className}`}
      />
    </picture>
  );
}

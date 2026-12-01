import { OFFICIAL_LOGO_PATH, type Language } from '../types/menu';

interface BrandLogoProps {
  lang?: Language;
  variant?: 'active' | 'dual';
  heightClass?: string;
  className?: string;
}

/**
 * Renders the official Geesha's Bite logo without altering proportions or redrawing artwork.
 */
export function BrandLogo({
  heightClass = 'h-10',
  className = '',
}: BrandLogoProps) {
  return (
    <img
      src={OFFICIAL_LOGO_PATH}
      alt="قيشا بايتز | Geesha's Bite"
      referrerPolicy="no-referrer"
      className={`${heightClass} w-auto object-contain select-none mix-blend-multiply brightness-[1.09] contrast-[1.32] ${className}`}
    />
  );
}

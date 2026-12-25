import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import type { Language } from '../types/menu';
import { t } from '../i18n/translations';
import { getResponsiveImageProps, type ImageSizesPreset } from '../lib/responsiveImage';
import { BrandLogo } from './BrandLogo';

interface ProductImageProps {
  src: string;
  alt: string;
  isPlaceholder?: boolean;
  lang: Language;
  className?: string;
  darkSurface?: boolean;
  compact?: boolean;
  priority?: boolean;
  sizesPreset?: ImageSizesPreset;
  imgClassName?: string;
}

export function ProductImage({
  src,
  alt,
  isPlaceholder = false,
  lang,
  className = 'aspect-[4/5] w-full',
  darkSurface = false,
  compact = false,
  priority = false,
  sizesPreset = 'card',
  imgClassName = '',
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showPlaceholder = !src || isPlaceholder || failed;

  if (showPlaceholder) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center text-center select-none ${
          darkSurface
            ? 'bg-[#18181B] text-[#A1A1AA]'
            : 'bg-[#EDE8E0] text-[#5C5C62]'
        } ${className}`}
      >
        <div
          className={`flex flex-col items-center justify-center ${
            compact ? 'p-2 gap-1.5' : 'p-5 gap-3'
          }`}
        >
          <div
            className={`rounded-lg bg-white flex items-center justify-center border border-[#E6E6E8] ${
              compact ? 'px-2 py-1' : 'px-3.5 py-2'
            }`}
          >
            <BrandLogo
              lang={lang}
              heightClass={compact ? 'h-5' : 'h-8'}
              className="opacity-90"
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium opacity-80">
            <ImageOff className="w-3.5 h-3.5 shrink-0" />
            <span>{compact ? t(lang, 'tempImageShort') : t(lang, 'tempImageLabel')}</span>
          </div>
        </div>
      </div>
    );
  }

  const responsive = getResponsiveImageProps(src, sizesPreset);

  return (
    <div
      className={`relative overflow-hidden ${
        darkSurface ? 'bg-[#18181B]' : 'bg-[#EAE4DA]'
      } ${className}`}
    >
      <img
        src={responsive.src}
        srcSet={responsive.srcSet}
        sizes={responsive.sizes}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : undefined}
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover object-center transition-transform duration-300 ease-out group-hover:scale-[1.02] ${imgClassName}`}
      />
    </div>
  );
}

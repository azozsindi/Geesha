import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Language, PromoBoardConfig, PromoSlide, PromoTheme } from '../types/menu';

interface PromoShowcaseBoardProps {
  lang: Language;
  promoBoard?: PromoBoardConfig | null;
  previewSlideId?: string | null;
  forceShow?: boolean;
  onSelectCta?: (targetType: 'category' | 'product', targetId: string) => void;
}

interface ThemeTokens {
  surface: string;
  border: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  highlight: string;
  meta: string;
  divider: string;
  cta: string;
  navBtn: string;
  dotActive: string;
  dotIdle: string;
  mediaBg: string;
}

const THEME_STYLES: Record<PromoTheme, ThemeTokens> = {
  obsidian: {
    surface: 'bg-[#111113]',
    border: 'border-[#27272A]',
    eyebrow: 'text-[#E8C98F]',
    title: 'text-white',
    subtitle: 'text-[#D4D4D8]',
    highlight: 'text-[#E8C98F]',
    meta: 'text-[#A1A1AA]',
    divider: 'border-white/12',
    cta: 'bg-white text-[#111113] hover:bg-[#F4F4F5]',
    navBtn: 'bg-white/10 hover:bg-white/20 text-white border-white/15',
    dotActive: 'bg-white w-6',
    dotIdle: 'bg-white/30 hover:bg-white/55 w-2',
    mediaBg: 'bg-[#1B1B1F]',
  },
  ivory: {
    surface: 'bg-white',
    border: 'border-[#E6E6E8]',
    eyebrow: 'text-[#5C5C62]',
    title: 'text-[#111113]',
    subtitle: 'text-[#52525B]',
    highlight: 'text-[#111113]',
    meta: 'text-[#71717A]',
    divider: 'border-[#E6E6E8]',
    cta: 'bg-[#111113] text-white hover:bg-[#27272A]',
    navBtn: 'bg-[#FAFAFA] hover:bg-[#F0F0F2] text-[#111113] border-[#E6E6E8]',
    dotActive: 'bg-[#111113] w-6',
    dotIdle: 'bg-[#D4D4D8] hover:bg-[#A1A1AA] w-2',
    mediaBg: 'bg-[#F4F4F5]',
  },
  emerald: {
    surface: 'bg-[#0F2A22]',
    border: 'border-[#1E4438]',
    eyebrow: 'text-[#D7C39A]',
    title: 'text-white',
    subtitle: 'text-[#CFE3DA]',
    highlight: 'text-[#F3E5C2]',
    meta: 'text-[#9EC0B3]',
    divider: 'border-white/15',
    cta: 'bg-white text-[#0F2A22] hover:bg-[#F2F7F5]',
    navBtn: 'bg-white/10 hover:bg-white/20 text-white border-white/15',
    dotActive: 'bg-white w-6',
    dotIdle: 'bg-white/30 hover:bg-white/55 w-2',
    mediaBg: 'bg-[#16372D]',
  },
  amber: {
    surface: 'bg-[#231914]',
    border: 'border-[#3B2B22]',
    eyebrow: 'text-[#E8C384]',
    title: 'text-[#FAF6F0]',
    subtitle: 'text-[#DED2C4]',
    highlight: 'text-[#E8C384]',
    meta: 'text-[#B8A695]',
    divider: 'border-[#FAF6F0]/14',
    cta: 'bg-[#FAF6F0] text-[#231914] hover:bg-[#EFE6DA]',
    navBtn: 'bg-[#FAF6F0]/10 hover:bg-[#FAF6F0]/20 text-[#FAF6F0] border-[#FAF6F0]/15',
    dotActive: 'bg-[#E8C384] w-6',
    dotIdle: 'bg-[#FAF6F0]/30 hover:bg-[#FAF6F0]/55 w-2',
    mediaBg: 'bg-[#2E211B]',
  },
};

function pickLocalized(lang: Language, ar?: string, en?: string): string {
  const arVal = (ar || '').trim();
  const enVal = (en || '').trim();
  return lang === 'ar' ? arVal || enVal : enVal || arVal;
}

export function PromoShowcaseBoard({
  lang,
  promoBoard,
  previewSlideId = null,
  forceShow = false,
  onSelectCta,
}: PromoShowcaseBoardProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const visibleSlides = useMemo<PromoSlide[]>(() => {
    if (!promoBoard) return [];
    if (!forceShow && !promoBoard.enabled) return [];
    const list = (promoBoard.slides ?? []).filter((slide) => {
      const hasTitle = Boolean(slide.titleAr.trim() || slide.titleEn.trim());
      if (!hasTitle) return false;
      if (forceShow && previewSlideId && slide.id === previewSlideId) return true;
      return slide.active;
    });
    return list;
  }, [forceShow, previewSlideId, promoBoard]);

  // Keep activeIndex in range or jump to previewSlideId when admin selects a slide to edit
  useEffect(() => {
    if (previewSlideId) {
      const idx = visibleSlides.findIndex((s) => s.id === previewSlideId);
      if (idx !== -1) {
        setActiveIndex(idx);
        return;
      }
    }
    if (activeIndex >= visibleSlides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, previewSlideId, visibleSlides]);

  // Respect prefers-reduced-motion & pause auto-rotation on hover/focus or while editing a slide
  useEffect(() => {
    if (visibleSlides.length <= 1 || paused || previewSlideId) return;
    const rotateSec = promoBoard?.autoRotateSec ?? 0;
    if (rotateSec < 4) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % visibleSlides.length);
    }, rotateSec * 1000);
    return () => window.clearInterval(timer);
  }, [paused, previewSlideId, promoBoard?.autoRotateSec, visibleSlides.length]);

  if (!forceShow && promoBoard?.showShowcaseBoard === false) return null;
  if (visibleSlides.length === 0) return null;

  const safeIndex = activeIndex < visibleSlides.length ? activeIndex : 0;
  const slide = visibleSlides[safeIndex];
  const theme = THEME_STYLES[slide.theme] ?? THEME_STYLES.obsidian;

  const eyebrow = pickLocalized(lang, slide.eyebrowAr, slide.eyebrowEn);
  const title = pickLocalized(lang, slide.titleAr, slide.titleEn);
  const subtitle = pickLocalized(lang, slide.subtitleAr, slide.subtitleEn);
  const highlight = pickLocalized(lang, slide.highlightAr, slide.highlightEn);
  const validUntil = pickLocalized(lang, slide.validUntilAr, slide.validUntilEn);
  const ctaLabel = pickLocalized(lang, slide.ctaLabelAr, slide.ctaLabelEn);

  const imageUrl = (slide.imageUrl || '').trim();
  const hasImage = Boolean(imageUrl && !failedImages[slide.id]);
  const hasAction =
    Boolean(ctaLabel) &&
    (slide.ctaTargetType === 'category' || slide.ctaTargetType === 'product') &&
    Boolean(slide.ctaTargetId?.trim());

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + visibleSlides.length) % visibleSlides.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % visibleSlides.length);
  };

  const ActionArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <section
      id="promo-showcase-board"
      aria-label={lang === 'ar' ? 'لوحة الإعلانات والعروض' : 'Promotions & Announcements'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className={`rounded-2xl border overflow-hidden transition-colors duration-200 ${theme.surface} ${theme.border}`}
    >
      <div
        key={slide.id}
        className="geesha-slide-enter grid grid-cols-1 md:grid-cols-12 items-stretch"
      >
        {/* Main Editorial Copy Column */}
        <div
          className={`${
            hasImage ? 'md:col-span-7' : highlight ? 'md:col-span-8' : 'md:col-span-12'
          } p-5 sm:p-7 lg:p-8 flex flex-col justify-between gap-5`}
        >
          <div className="space-y-3">
            {/* Unboxed typographic metadata kicker */}
            {(eyebrow || validUntil) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
                {eyebrow && <span className={theme.eyebrow}>{eyebrow}</span>}
                {eyebrow && validUntil && (
                  <span aria-hidden="true" className={theme.meta}>
                    ·
                  </span>
                )}
                {validUntil && <span className={theme.meta}>{validUntil}</span>}
              </div>
            )}

            <h2
              className={`text-xl sm:text-2xl lg:text-[28px] font-bold tracking-tight leading-snug text-balance ${theme.title}`}
            >
              {title}
            </h2>

            {subtitle && (
              <p className={`text-sm sm:text-[15px] leading-relaxed max-w-2xl ${theme.subtitle}`}>
                {subtitle}
              </p>
            )}
          </div>

          {/* Footer Action Row */}
          <div
            className={`pt-4 border-t ${theme.divider} flex flex-wrap items-center justify-between gap-3`}
          >
            <div className="flex flex-wrap items-center gap-4">
              {hasAction && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      onSelectCta &&
                      (slide.ctaTargetType === 'category' || slide.ctaTargetType === 'product') &&
                      slide.ctaTargetId
                    ) {
                      onSelectCta(slide.ctaTargetType, slide.ctaTargetId);
                    }
                  }}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${theme.cta}`}
                >
                  <span>{ctaLabel}</span>
                  <ActionArrow className="w-4 h-4 shrink-0" />
                </button>
              )}

              {hasImage && highlight && (
                <div className={`text-sm sm:text-base font-bold tabular-nums ${theme.highlight}`}>
                  {highlight}
                </div>
              )}
            </div>

            {/* Carousel Controls when > 1 active slide */}
            {visibleSlides.length > 1 && (
              <div className="flex items-center gap-2 ms-auto">
                <div
                  className="flex items-center gap-1.5 px-1"
                  role="tablist"
                  aria-label={lang === 'ar' ? 'شرائح العروض' : 'Offer slides'}
                >
                  {visibleSlides.map((s, idx) => {
                    const isCurrent = idx === safeIndex;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={isCurrent}
                        aria-label={
                          lang === 'ar'
                            ? `عرض ${idx + 1} من ${visibleSlides.length}`
                            : `Slide ${idx + 1} of ${visibleSlides.length}`
                        }
                        onClick={() => setActiveIndex(idx)}
                        className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                          isCurrent ? theme.dotActive : theme.dotIdle
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label={lang === 'ar' ? 'العرض السابق' : 'Previous offer'}
                    className={`w-9 h-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${theme.navBtn}`}
                  >
                    {lang === 'ar' ? (
                      <ChevronRight className="w-4 h-4" />
                    ) : (
                      <ChevronLeft className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label={lang === 'ar' ? 'العرض التالي' : 'Next offer'}
                    className={`w-9 h-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer ${theme.navBtn}`}
                  >
                    {lang === 'ar' ? (
                      <ChevronLeft className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Visual Media Column OR Typographic Offer Callout Column */}
        {hasImage ? (
          <div
            className={`md:col-span-5 relative min-h-[210px] sm:min-h-[240px] md:min-h-full overflow-hidden ${theme.mediaBg}`}
          >
            <img
              src={imageUrl}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedImages((prev) => ({
                  ...prev,
                  [slide.id]: true,
                }))
              }
              className="w-full h-full object-cover object-center transition-transform duration-300 hover:scale-[1.02]"
            />
          </div>
        ) : highlight ? (
          <div
            className={`md:col-span-4 px-5 pb-6 md:p-7 lg:p-8 flex flex-col justify-center md:items-center md:text-center border-t md:border-t-0 md:border-s ${theme.divider}`}
          >
            <div
              className={`text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight leading-tight tabular-nums text-balance ${theme.highlight}`}
            >
              {highlight}
            </div>
            {eyebrow && (
              <div className={`text-xs font-medium mt-2 ${theme.meta}`}>
                {lang === 'ar' ? 'عرض حصري في قيشا بايتز' : "Exclusive at Geesha's Bite"}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}

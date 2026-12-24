import { useEffect, useMemo, useState } from 'react';
import { Columns2, Columns3, Maximize2, Minimize2, ArrowRight, ArrowLeft } from 'lucide-react';
import {
  type AppView,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
} from '../types/menu';
import { t } from '../i18n/translations';
import { SAUCE_INGREDIENTS_META } from '../catalog/defaultMenu';
import { BrandLogo } from './BrandLogo';
import { ProductImage } from './ProductImage';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { formatCategoryName, formatDisplayName } from '../lib/formatters';

interface CashierDisplayViewProps {
  lang: Language;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  onToggleLanguage: () => void;
  onNavigate: (view: AppView) => void;
}

export function CashierDisplayView({
  lang,
  categories,
  products,
  modifiers,
  defaultToppingPrice,
  onToggleLanguage,
  onNavigate,
}: CashierDisplayViewProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [columns, setColumns] = useState<2 | 3>(3);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may restrict fullscreen inside nested iframes
    }
  };

  // Cashier display strictly shows ONLY available, visible, and approved products
  const availableProducts = useMemo(
    () =>
      products
        .filter((p) => p.available && p.visible && p.isApproved)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [products]
  );

  const displayCategories = useMemo(() => {
    return categories
      .filter((c) => c.visible)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter((c) => {
        if (c.id === 'cat_toppings') return true;
        return availableProducts.some((p) => p.categoryId === c.id);
      });
  }, [categories, availableProducts]);

  const approvedToppings = useMemo(
    () =>
      modifiers
        .filter((m) => m.active && m.isApproved && m.type === 'topping')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [modifiers]
  );

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen bg-[#0D0D0F] text-white flex flex-col">
      {/* Landscape Signage Top Bar */}
      <header className="bg-[#141417] border-b border-[#26262B] px-5 lg:px-8 py-3.5">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-white rounded-lg px-3.5 py-2 shrink-0">
              <BrandLogo lang={lang} variant="dual" heightClass="h-8 lg:h-10" />
            </div>
            <div>
              <h1 className="text-lg lg:text-2xl font-bold tracking-tight text-white">
                {t(lang, 'brandFull')}
              </h1>
              <p className="text-xs text-[#A1A1AA]">
                {t(lang, 'cashierTitle')} · {t(lang, 'cashierAvailableOnly')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Column Layout Toggle */}
            <div className="hidden lg:flex items-center bg-[#1E1E24] border border-[#2D2D34] rounded-lg p-1">
              <button
                type="button"
                onClick={() => setColumns(2)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  columns === 2 ? 'bg-white text-[#111113]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>{t(lang, 'cashierColumns2')}</span>
              </button>
              <button
                type="button"
                onClick={() => setColumns(3)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  columns === 3 ? 'bg-white text-[#111113]' : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>{t(lang, 'cashierColumns3')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleLanguage}
              className="px-3.5 py-2 text-xs font-semibold bg-[#1E1E24] hover:bg-[#2A2A32] border border-[#2D2D34] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {t(lang, 'switchLang')}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white hover:bg-[#E4E4E7] text-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'cashierExitFullscreen')}</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'cashierFullscreen')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('menu')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E1E24] text-white border border-[#2D2D34] hover:bg-[#2A2A32] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <BackIcon className="w-3.5 h-3.5" />
              <span>{t(lang, 'cashierBackToMenu')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Digital Board Grid */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-5 lg:px-8 py-6 lg:py-8">
        {availableProducts.length === 0 ? (
          <div className="bg-[#141417] border border-[#26262B] rounded-xl p-12 text-center text-[#A1A1AA]">
            {t(lang, 'cashierNoProducts')}
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 md:grid-cols-2 ${
              columns === 3 ? 'xl:grid-cols-3' : 'xl:grid-cols-2'
            } gap-6 items-start`}
          >
            {displayCategories.map((category) => {
              const catTitle = formatCategoryName(
                lang === 'ar' ? category.nameAr : category.nameEn,
                lang
              );
              const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

              if (category.id === 'cat_toppings') {
                return (
                  <section
                    key={category.id}
                    className="bg-[#141417] border border-[#26262B] rounded-xl overflow-hidden"
                  >
                    <div className="px-5 py-4 border-b border-[#26262B] flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-bold text-white tracking-wide">{catTitle}</h2>
                        {catSub && <p className="text-xs text-[#A1A1AA] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-2xl font-bold text-white inline-flex items-center gap-1.5">
                        <span>{defaultToppingPrice}</span>
                        <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#A1A1AA]" />
                      </span>
                    </div>
                    <div className="p-5">
                      {approvedToppings.length > 0 ? (
                        <div className="space-y-2.5">
                          {approvedToppings.map((top) => {
                            const meta = SAUCE_INGREDIENTS_META[top.id];
                            return (
                              <div
                                key={top.id}
                                className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#202026] last:border-0 last:pb-0"
                              >
                                <div className="min-w-0">
                                  <div className="text-sm lg:text-base font-semibold text-white">
                                    {formatDisplayName(lang === 'ar' ? top.nameAr : top.nameEn)}
                                  </div>
                                  {meta && (
                                    <div className="text-[11px] text-[#A1A1AA] mt-0.5">
                                      {lang === 'ar' ? meta.ar : meta.en}
                                    </div>
                                  )}
                                </div>
                                <span className="font-mono-num text-sm lg:text-base font-bold text-white shrink-0 inline-flex items-center gap-1">
                                  <span>{top.price ?? defaultToppingPrice}</span>
                                  <SaudiRiyalSymbol className="h-[0.85em] w-auto text-[#A1A1AA]" />
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-4">
                          <p className="text-sm text-[#D4D4D8]">
                            {t(lang, 'toppingStandardRuleDesc')}
                          </p>
                          <span className="font-mono-num text-xl font-bold text-white shrink-0 inline-flex items-center gap-1.5">
                            <span>{defaultToppingPrice}</span>
                            <SaudiRiyalSymbol className="h-[0.78em] w-auto text-[#A1A1AA]" />
                          </span>
                        </div>
                      )}
                    </div>
                  </section>
                );
              }

              const catItems = availableProducts.filter((p) => p.categoryId === category.id);
              if (catItems.length === 0) return null;

              return (
                <section
                  key={category.id}
                  className="bg-[#141417] border border-[#26262B] rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-4 border-b border-[#26262B] flex items-baseline justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-white tracking-wide">{catTitle}</h2>
                      {catSub && <p className="text-xs text-[#A1A1AA] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="h-1 w-8 rounded-full bg-white/80 shrink-0" />
                  </div>

                  <div className="divide-y divide-[#202026]">
                    {catItems.map((prod) => {
                      const title = lang === 'ar' ? prod.nameAr : prod.nameEn;
                      const secondary = lang === 'ar' ? prod.nameEn : prod.nameAr;
                      return (
                        <div
                          key={prod.id}
                          className="p-4 flex items-center gap-4 hover:bg-[#19191E] transition-colors"
                        >
                          <div className="w-24 h-20 rounded-lg overflow-hidden shrink-0 border border-[#26262B]">
                            <ProductImage
                              src={prod.imageUrl}
                              alt={title}
                              isPlaceholder={prod.isPlaceholderImage}
                              lang={lang}
                              darkSurface
                              compact
                              className="w-full h-full"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <h3 className="text-lg lg:text-xl font-bold text-white truncate">
                              {title}
                            </h3>
                            <div className="flex items-center gap-2 text-xs text-[#A1A1AA] mt-0.5">
                              {secondary && secondary.toLowerCase() !== title.toLowerCase() && (
                                <span className="font-display truncate">{secondary}</span>
                              )}
                              {prod.volumeMl !== null && (
                                <>
                                  {secondary && secondary.toLowerCase() !== title.toLowerCase() && (
                                    <span aria-hidden="true">·</span>
                                  )}
                                  <span className="tabular-nums shrink-0">
                                    {prod.volumeApprox ? '~' : ''}
                                    {prod.volumeMl} {t(lang, 'ml')}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 text-end">
                            {prod.price !== null ? (
                              <div className="font-mono-num text-2xl lg:text-3xl font-bold text-white inline-flex items-center gap-1.5">
                                <span>{prod.price}</span>
                                <SaudiRiyalSymbol className="h-[0.72em] w-auto text-[#A1A1AA]" />
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-[#A1A1AA]">
                                {t(lang, 'priceAtCounter')}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

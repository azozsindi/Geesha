import { useMemo, useState } from 'react';
import { AlertCircle, Eye, Search, X } from 'lucide-react';
import {
  type AppView,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
} from '../types/menu';
import { t } from '../i18n/translations';
import {
  DEFAULT_PRODUCT_IMAGES,
  PRODUCT_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
} from '../data/defaultMenu';
import { BrandLogo } from './BrandLogo';
import { ProductImage } from './ProductImage';
import { ProductDetailModal } from './ProductDetailModal';

interface CustomerMenuViewProps {
  mode: 'home' | 'qr' | 'preview';
  lang: Language;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  loading: boolean;
  onToggleLanguage: () => void;
  onNavigate?: (view: AppView) => void;
  onExitPreview?: () => void;
}

function formatTabLabel(label: string): string {
  return label
    .replace(/\s*[–—\-·|]\s*~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
    .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
    .replace(/\s+~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
    .trim();
}

function stripSizeParens(label: string): string {
  return label.replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '').trim();
}

export function CustomerMenuView({
  mode,
  lang,
  categories,
  products,
  modifiers,
  defaultToppingPrice,
  loading,
  onToggleLanguage,
  onExitPreview,
}: CustomerMenuViewProps) {
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<MenuProduct | null>(null);

  const visibleCategories = useMemo(() => {
    return categories
      .filter((c) => c.visible)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [categories]);

  const approvedVisibleProducts = useMemo(() => {
    return products
      .filter((p) => p.visible && p.isApproved)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [products]);

  const approvedToppings = useMemo(() => {
    return modifiers
      .filter((m) => m.active && m.isApproved && m.type === 'topping')
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [modifiers]);

  // Only show categories that have at least 1 approved visible product, OR the Sauce Cups section
  const activeMenuCategories = useMemo(() => {
    return visibleCategories.filter((cat) => {
      if (cat.id === 'cat_toppings') return true;
      return approvedVisibleProducts.some((p) => p.categoryId === cat.id);
    });
  }, [visibleCategories, approvedVisibleProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvedVisibleProducts.filter((p) => {
      if (activeCategoryId !== 'all' && p.categoryId !== activeCategoryId) return false;
      if (!q) return true;
      return (
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.descriptionAr.toLowerCase().includes(q) ||
        p.descriptionEn.toLowerCase().includes(q)
      );
    });
  }, [approvedVisibleProducts, activeCategoryId, searchQuery]);

  const filteredSauces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return approvedToppings;
    return approvedToppings.filter((m) => {
      const meta = SAUCE_INGREDIENTS_META[m.id];
      return (
        m.nameAr.toLowerCase().includes(q) ||
        m.nameEn.toLowerCase().includes(q) ||
        (meta?.ar.toLowerCase().includes(q) ?? false) ||
        (meta?.en.toLowerCase().includes(q) ?? false)
      );
    });
  }, [approvedToppings, searchQuery]);

  const categoriesToRender = useMemo(() => {
    if (activeCategoryId === 'all') return activeMenuCategories;
    return activeMenuCategories.filter((c) => c.id === activeCategoryId);
  }, [activeMenuCategories, activeCategoryId]);

  const resolveProductPhoto = (product: MenuProduct) => {
    if (product.imageUrl && !product.isPlaceholderImage) {
      return { src: product.imageUrl, isPlaceholder: false };
    }
    const fallback = DEFAULT_PRODUCT_IMAGES[product.id];
    if (fallback) {
      return { src: fallback, isPlaceholder: false };
    }
    return { src: product.imageUrl, isPlaceholder: product.isPlaceholderImage };
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111113] flex flex-col">
      {/* Draft Preview Banner (Admin preview only) */}
      {mode === 'preview' && (
        <div className="bg-[#111113] text-white px-4 py-2.5 sticky top-0 z-40">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm">
              <Eye className="w-4 h-4 text-white shrink-0" />
              <span>{t(lang, 'previewModeBanner')}</span>
            </div>
            <button
              type="button"
              onClick={onExitPreview}
              className="px-3.5 py-1.5 bg-white text-[#111113] text-xs font-semibold rounded-lg hover:bg-[#F3F3F5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'exitPreview')}
            </button>
          </div>
        </div>
      )}

      {/* Brand Digital Menu Header — Logo + Bilingual Brand + Our Menu + Language Switcher */}
      <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo lang={lang} heightClass="h-9 sm:h-10" className="shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-sm sm:text-base font-bold text-[#111113] truncate">
                {t(lang, 'brandFull')}
              </div>
              <div className="text-[11px] sm:text-xs text-[#71717A] truncate">
                {lang === 'ar' ? 'قائمة الطعام · Our Menu' : 'Our Menu · قائمة الطعام'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLanguage}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {t(lang, 'switchLang')}
          </button>
        </div>
      </header>

      {/* Menu Title + Quick Search + Category Navigation Bar */}
      <section className="bg-white border-b border-[#E6E6E8] md:sticky md:top-16 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#111113]">
              {lang === 'ar' ? 'قائمة الطعام' : 'Our Menu'}
            </h1>

            <div className="relative sm:w-72">
              <Search className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchPlaceholder')}
                className="w-full ps-9 pe-8 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg text-[#111113] placeholder:text-[#71717A] focus:outline-none focus:bg-white focus:border-[#111113]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t(lang, 'close')}
                  className="absolute top-1/2 -translate-y-1/2 end-2.5 text-[#71717A] hover:text-[#111113] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Horizontal Category Tabs (Clean Labels, Zero ml Clutter) */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
            role="tablist"
            aria-label={t(lang, 'navMenu')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCategoryId === 'all'}
              onClick={() => setActiveCategoryId('all')}
              className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeCategoryId === 'all'
                  ? 'bg-[#111113] text-white'
                  : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
              }`}
            >
              {t(lang, 'allCategories')}
            </button>
            {activeMenuCategories.map((cat) => {
              const isSelected = activeCategoryId === cat.id;
              const cleanTabLabel = formatTabLabel(lang === 'ar' ? cat.nameAr : cat.nameEn);
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveCategoryId(cat.id)}
                  className={`px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-[#111113] text-white'
                      : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                  }`}
                >
                  {cleanTabLabel}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Digital Menu Content (Read-Only Display) */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-10">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white border border-[#E6E6E8] rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-[#EEEEF0]" />
                <div className="p-4 space-y-2.5">
                  <div className="h-4 w-32 bg-[#EEEEF0] rounded" />
                  <div className="h-3 w-44 bg-[#EEEEF0] rounded" />
                  <div className="h-5 w-20 bg-[#EEEEF0] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {categoriesToRender.map((category) => {
              // 1. SAUCE CUPS SECTION — 10 Separate Individual Cards (60 ml · 3 SAR)
              if (category.id === 'cat_toppings') {
                const catTitle = formatTabLabel(lang === 'ar' ? category.nameAr : category.nameEn);
                const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

                if (searchQuery.trim() && filteredSauces.length === 0) {
                  return null;
                }

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-3 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-sm font-bold text-[#111113] shrink-0">
                        60 {t(lang, 'ml')} · {defaultToppingPrice} {t(lang, 'sarCode')}
                      </span>
                    </div>

                    {filteredSauces.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {filteredSauces.map((sauce) => {
                          const meta = SAUCE_INGREDIENTS_META[sauce.id];
                          const nameAr = stripSizeParens(sauce.nameAr);
                          const nameEn = stripSizeParens(sauce.nameEn);
                          const primary = lang === 'ar' ? nameAr : nameEn;
                          const secondary = lang === 'ar' ? nameEn : nameAr;

                          return (
                            <article
                              key={sauce.id}
                              className="bg-white border border-[#E6E6E8] rounded-xl p-4 flex flex-col justify-between gap-3"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <h3 className="text-base font-bold text-[#111113] leading-snug">
                                      {primary}
                                    </h3>
                                    {secondary &&
                                      secondary.toLowerCase() !== primary.toLowerCase() && (
                                        <p className="text-xs font-display text-[#71717A] mt-0.5">
                                          {secondary}
                                        </p>
                                      )}
                                  </div>
                                  <span className="font-mono-num text-[11px] text-[#71717A] whitespace-nowrap shrink-0">
                                    60 {t(lang, 'ml')}
                                  </span>
                                </div>

                                {meta && (
                                  <p className="text-xs text-[#5C5C62] mt-2 leading-relaxed">
                                    <span className="font-semibold text-[#111113]">
                                      {lang === 'ar' ? 'المكونات: ' : 'Ingredients: '}
                                    </span>
                                    {lang === 'ar' ? meta.ar : meta.en}
                                  </p>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                <span className="font-mono-num text-base font-bold text-[#111113]">
                                  {sauce.price ?? defaultToppingPrice}{' '}
                                  <span className="text-xs font-semibold text-[#5C5C62]">
                                    {t(lang, 'sarCode')}
                                  </span>
                                </span>
                                <span className="text-[11px] text-[#71717A]">
                                  {lang === 'ar' ? 'علبة صوص' : 'Sauce Cup'}
                                </span>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="bg-white border border-[#E6E6E8] rounded-xl p-6 text-center text-xs text-[#5C5C62]">
                        {t(lang, 'noModifiersYet')}
                      </div>
                    )}
                  </section>
                );
              }

              const catProducts = filteredProducts.filter((p) => p.categoryId === category.id);
              if (catProducts.length === 0) return null;

              const catTitle = formatTabLabel(lang === 'ar' ? category.nameAr : category.nameEn);
              const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

              // 2. SIGNATURE SECTION — Featured Read-Only Showcase Card (24 SAR)
              if (category.id === 'cat_signature' && catProducts.length === 1) {
                const sig = catProducts[0];
                const sigPhoto = resolveProductPhoto(sig);
                const sigTitle =
                  lang === 'ar'
                    ? sig.nameAr.toLowerCase() === 'signature'
                      ? 'سيجنتشر'
                      : sig.nameAr
                    : sig.nameEn;
                const sigSecondary = lang === 'ar' ? sig.nameEn : sig.nameAr;

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      {sig.price !== null && (
                        <span className="font-mono-num text-base font-bold text-[#111113] shrink-0">
                          {sig.price} {t(lang, 'sarCode')}
                        </span>
                      )}
                    </div>

                    <article
                      onClick={() => setSelectedProduct(sig)}
                      className={`group bg-white border-2 border-[#111113] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 transition-colors cursor-pointer ${
                        !sig.available ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="md:col-span-5 bg-[#F4F4F5] min-h-[240px] md:min-h-[280px] relative">
                        <ProductImage
                          src={sigPhoto.src}
                          alt={sigTitle}
                          isPlaceholder={sigPhoto.isPlaceholder}
                          lang={lang}
                          className="w-full h-full min-h-[240px] md:min-h-[280px]"
                        />
                        {!sig.available && (
                          <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                            <span className="px-3 py-1 bg-white text-[#111113] text-xs font-bold rounded-md">
                              {t(lang, 'unavailable')}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-xl sm:text-2xl font-bold text-[#111113] leading-tight">
                                {sigTitle}
                              </h3>
                              {sigSecondary &&
                                sigSecondary.toLowerCase() !== sigTitle.toLowerCase() && (
                                  <p className="text-xs sm:text-sm font-display text-[#71717A] mt-0.5">
                                    {sigSecondary}
                                  </p>
                                )}
                            </div>
                            {sig.price !== null && (
                              <div className="px-3.5 py-2 bg-[#111113] text-white rounded-xl font-mono-num text-xl font-bold shrink-0 leading-none">
                                {sig.price}{' '}
                                <span className="text-xs font-medium text-white/80">
                                  {t(lang, 'sarCode')}
                                </span>
                              </div>
                            )}
                          </div>

                          <p className="text-sm text-[#5C5C62] leading-relaxed">
                            {lang === 'ar'
                              ? 'كومبو مميز يتكون من كوب مشروب (~400 مل) وبول (500 مل).'
                              : 'Signature stacked combo featuring 1 cold cup (~400 ml) and 1 bowl (500 ml).'}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-[#5C5C62]">
                            {lang === 'ar'
                              ? `إضافة علبة صوص (60 مل): ${defaultToppingPrice} SAR`
                              : `Add 60 ml sauce cup: ${defaultToppingPrice} SAR`}
                          </span>
                          <span className="text-xs font-semibold text-[#111113] underline underline-offset-4 whitespace-nowrap shrink-0">
                            {lang === 'ar' ? 'عرض التفاصيل والمكونات' : 'View details & ingredients'}
                          </span>
                        </div>
                      </div>
                    </article>
                  </section>
                );
              }

              // 3. STANDARD PRODUCT SECTIONS — Large Appetizing Visual Cards
              const isSignatureCupsSection = category.id === 'cat_cups';

              return (
                <section key={category.id} className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                      {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="text-xs text-[#71717A] tabular-nums shrink-0">
                      {catProducts.length}{' '}
                      {lang === 'ar' ? 'صنف' : catProducts.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {catProducts.map((product) => {
                      const photo = resolveProductPhoto(product);
                      const title = lang === 'ar' ? product.nameAr : product.nameEn;
                      const secondary = lang === 'ar' ? product.nameEn : product.nameAr;
                      const description =
                        lang === 'ar' ? product.descriptionAr : product.descriptionEn;
                      const allergen = PRODUCT_ALLERGENS_META[product.id];

                      return (
                        <article
                          key={product.id}
                          onClick={() => setSelectedProduct(product)}
                          className={`group bg-white border border-[#E6E6E8] hover:border-[#111113] rounded-2xl overflow-hidden flex flex-col transition-all duration-150 cursor-pointer ${
                            !product.available ? 'opacity-65' : ''
                          }`}
                        >
                          {/* Large Realistic Product Photo */}
                          <div className="relative aspect-[4/3] w-full bg-[#F4F4F5] overflow-hidden">
                            <ProductImage
                              src={photo.src}
                              alt={title}
                              isPlaceholder={photo.isPlaceholder}
                              lang={lang}
                              className="w-full h-full"
                            />
                            {!product.available && (
                              <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                <span className="px-3 py-1 bg-white text-[#111113] text-xs font-bold rounded-md">
                                  {t(lang, 'unavailable')}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Card Body */}
                          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5">
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-1">
                                <div className="min-w-0">
                                  <h3 className="text-lg font-bold text-[#111113] leading-snug">
                                    {title}
                                  </h3>
                                  {secondary &&
                                    secondary.toLowerCase() !== title.toLowerCase() && (
                                      <p className="text-xs text-[#71717A] font-display mt-0.5">
                                        {secondary}
                                      </p>
                                    )}
                                </div>
                                {product.volumeMl !== null && (
                                  <span className="font-mono-num text-xs text-[#5C5C62] whitespace-nowrap shrink-0 mt-0.5">
                                    {product.volumeApprox ? '~' : ''}
                                    {product.volumeMl} {t(lang, 'ml')}
                                  </span>
                                )}
                              </div>

                              {description && (
                                <p className="text-xs sm:text-sm text-[#5C5C62] mt-2 line-clamp-3 leading-relaxed">
                                  {description}
                                </p>
                              )}

                              {allergen && (
                                <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-[#5C5C62]">
                                  <AlertCircle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                                  <span>
                                    <strong className="text-[#111113] font-semibold">
                                      {lang === 'ar' ? 'مسببات الحساسية: ' : 'Allergens: '}
                                    </strong>
                                    {lang === 'ar' ? allergen.ar : allergen.en}
                                  </span>
                                </div>
                              )}
                            </div>

                            <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                              {product.price !== null ? (
                                <div className="font-mono-num text-xl font-bold text-[#111113]">
                                  {product.price}{' '}
                                  <span className="text-xs font-semibold text-[#5C5C62]">
                                    {t(lang, 'sarCode')}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-xs font-semibold text-[#5C5C62]">
                                  {isSignatureCupsSection
                                    ? lang === 'ar'
                                      ? 'متاح ضمن كومبو السيجنتشر'
                                      : 'Available in Signature Combo'
                                    : t(lang, 'priceAtCounter')}
                                </span>
                              )}

                              <span className="text-xs font-medium text-[#71717A] group-hover:text-[#111113] transition-colors shrink-0">
                                {lang === 'ar' ? 'التفاصيل' : 'Details'}
                              </span>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            {filteredProducts.length === 0 &&
              (activeCategoryId !== 'cat_toppings' || filteredSauces.length === 0) && (
                <div className="bg-white border border-[#E6E6E8] rounded-xl p-8 text-center">
                  <p className="text-sm text-[#5C5C62]">
                    {searchQuery.trim() ? t(lang, 'noSearchResults') : t(lang, 'emptyCategory')}
                  </p>
                </div>
              )}
          </>
        )}
      </main>

      {/* Clean Minimal Menu Footnote */}
      <div className="py-5 text-center text-xs text-[#71717A] border-t border-[#ECECEE] bg-white">
        {t(lang, 'brandFull')} ·{' '}
        {lang === 'ar' ? 'جميع الأسعار بالريال السعودي SAR' : 'All prices in SAR'}
      </div>

      {/* Read-Only Product Details Modal */}
      <ProductDetailModal
        product={selectedProduct}
        category={categories.find((c) => c.id === selectedProduct?.categoryId)}
        modifiers={modifiers}
        defaultToppingPrice={defaultToppingPrice}
        lang={lang}
        onClose={() => setSelectedProduct(null)}
      />
    </div>
  );
}

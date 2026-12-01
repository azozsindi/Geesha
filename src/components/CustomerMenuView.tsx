import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, QrCode, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  type AppView,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
} from '../types/menu';
import { t } from '../i18n/translations';
import { SAUCE_INGREDIENTS_META } from '../data/defaultMenu';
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

export function CustomerMenuView({
  mode,
  lang,
  categories,
  products,
  modifiers,
  defaultToppingPrice,
  loading,
  onToggleLanguage,
  onNavigate,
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

  // Only show categories that have at least 1 approved visible product, OR the Toppings section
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

  const categoriesToRender = useMemo(() => {
    if (activeCategoryId === 'all') return activeMenuCategories;
    return activeMenuCategories.filter((c) => c.id === activeCategoryId);
  }, [activeMenuCategories, activeCategoryId]);

  const signatureHighlight = useMemo(
    () =>
      approvedVisibleProducts.find((p) => p.id === 'prod_signature') ||
      approvedVisibleProducts[0] ||
      null,
    [approvedVisibleProducts]
  );

  const DirectionArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111113] flex flex-col">
      {/* Draft Preview Banner */}
      {mode === 'preview' && (
        <div className="bg-[#111113] text-white px-4 py-3 sticky top-0 z-40">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <Eye className="w-4 h-4 text-white shrink-0" />
              <span>{t(lang, 'previewModeBanner')}</span>
            </div>
            <button
              type="button"
              onClick={onExitPreview}
              className="px-4 py-1.5 bg-white text-[#111113] text-xs font-semibold rounded-lg hover:bg-[#F3F3F5] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'exitPreview')}
            </button>
          </div>
        </div>
      )}

      {/* Standalone Mobile QR Menu Compact Header (keeps mobile sticky <= 15% viewport) */}
      {mode === 'qr' && (
        <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30">
          <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo lang={lang} heightClass="h-9 sm:h-10" className="shrink-0" />
              <span className="text-sm sm:text-base font-bold text-[#111113] truncate">
                {t(lang, 'brandFull')}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleLanguage}
              className="px-3.5 py-2 text-xs font-semibold text-[#111113] bg-[#F3F3F5] hover:bg-[#E6E6E8] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'switchLang')}
            </button>
          </div>
        </header>
      )}

      {/* Homepage Editorial Hero */}
      {mode === 'home' && (
        <section className="bg-white border-b border-[#E6E6E8]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              {/* Brand Copy & Primary Focal Action */}
              <div className="lg:col-span-6 flex flex-col justify-center">
                <div className="mb-6">
                  <BrandLogo lang={lang} variant="dual" heightClass="h-14 sm:h-16" />
                </div>
                <p className="text-xs font-medium text-[#5C5C62] mb-2">
                  {t(lang, 'foodTruckSubtitle')}
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#111113] leading-[1.15] [text-wrap:balance] mb-4">
                  {t(lang, 'brandFull')}
                </h1>
                <p className="text-base text-[#5C5C62] leading-relaxed max-w-xl mb-8">
                  {t(lang, 'heroTagline')}
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <a
                    href="#menu-catalog"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{t(lang, 'heroExploreMenu')}</span>
                    <DirectionArrow className="w-4 h-4" />
                  </a>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('qr')}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#D4D4D8] text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>{t(lang, 'heroOpenQr')}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Signature Studio Showcase */}
              <div className="lg:col-span-6">
                {signatureHighlight && (
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(signatureHighlight)}
                    className="group relative w-full h-full min-h-[260px] lg:min-h-[340px] rounded-xl overflow-hidden border border-[#E6E6E8] bg-[#F3F3F5] text-start cursor-pointer block"
                  >
                    <ProductImage
                      src={signatureHighlight.imageUrl}
                      alt={lang === 'ar' ? signatureHighlight.nameAr : signatureHighlight.nameEn}
                      isPlaceholder={signatureHighlight.isPlaceholderImage}
                      lang={lang}
                      className="w-full h-full min-h-[260px] lg:min-h-[340px]"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-6 text-white">
                      <div className="flex items-end justify-between gap-4">
                        <div>
                          <div className="text-xs text-white/80 mb-1">
                            {lang === 'ar'
                              ? 'سيجنتشر · كوب ~400 مل + بول 500 مل'
                              : 'Signature · Cup ~400 ml + Bowl 500 ml'}
                          </div>
                          <div className="text-2xl font-bold font-display">
                            {lang === 'ar'
                              ? signatureHighlight.nameAr
                              : signatureHighlight.nameEn}
                          </div>
                        </div>
                        {signatureHighlight.price !== null && (
                          <div className="font-mono-num text-2xl font-bold text-white shrink-0">
                            {signatureHighlight.price}{' '}
                            <span className="text-sm font-medium text-white/85">SAR</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Category Filter Bar & Search */}
      <section
        id="menu-catalog"
        className={`bg-[#FAFAFA] border-b border-[#E6E6E8] ${
          mode === 'qr' ? 'md:sticky md:top-16 z-20' : 'md:sticky md:top-16 z-20'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Horizontal Category Tabs */}
            <div
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
              role="tablist"
              aria-label={t(lang, 'navMenu')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeCategoryId === 'all'}
                onClick={() => setActiveCategoryId('all')}
                className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeCategoryId === 'all'
                    ? 'bg-[#111113] text-white'
                    : 'bg-white text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                }`}
              >
                {t(lang, 'allCategories')}
              </button>
              {activeMenuCategories.map((cat) => {
                const isSelected = activeCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={`px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#111113] text-white'
                        : 'bg-white text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                    }`}
                  >
                    {lang === 'ar' ? cat.nameAr : cat.nameEn}
                  </button>
                );
              })}
            </div>

            {/* Clean Search Input */}
            <div className="relative sm:w-64 shrink-0">
              <Search className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(lang, 'searchPlaceholder')}
                className="w-full ps-9 pe-8 py-2 text-sm bg-white border border-[#E6E6E8] rounded-lg text-[#111113] placeholder:text-[#71717A] focus:outline-none focus:border-[#111113]"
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
        </div>
      </section>

      {/* Main Menu Catalog */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-12">
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white border border-[#E6E6E8] rounded-xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-[#EEEEF0]" />
                <div className="p-4 space-y-3">
                  <div className="h-4 w-24 bg-[#EEEEF0] rounded" />
                  <div className="h-5 w-40 bg-[#EEEEF0] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {categoriesToRender.map((category) => {
              // Special rendering for TOPPINGS & EXTRAS section
              if (category.id === 'cat_toppings') {
                const catTitle = lang === 'ar' ? category.nameAr : category.nameEn;
                const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;
                const catProducts = filteredProducts.filter((p) => p.categoryId === category.id);

                if (
                  searchQuery.trim() &&
                  catProducts.length === 0 &&
                  !approvedToppings.some(
                    (m) =>
                      m.nameAr.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      m.nameEn.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                ) {
                  return null;
                }

                return (
                  <section key={category.id} className="space-y-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-[#111113]">
                          {catTitle}
                        </h2>
                        {catSub && <p className="text-sm text-[#5C5C62] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-base font-bold text-[#111113]">
                        {defaultToppingPrice} {t(lang, 'sarCode')}
                      </span>
                    </div>

                    <div className="bg-white border border-[#E6E6E8] rounded-xl p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#F0F0F2]">
                        <div>
                          <h3 className="text-base font-semibold text-[#111113]">
                            {t(lang, 'toppingStandardRuleTitle')}
                          </h3>
                          <p className="text-sm text-[#5C5C62] mt-1">
                            {t(lang, 'toppingStandardRuleDesc')}
                          </p>
                        </div>
                        <div className="font-mono-num text-2xl font-bold text-[#111113] shrink-0">
                          {defaultToppingPrice}{' '}
                          <span className="text-sm font-semibold text-[#5C5C62]">
                            {t(lang, 'sarCode')}
                          </span>
                        </div>
                      </div>

                      {approvedToppings.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 pt-5">
                          {approvedToppings.map((top) => {
                            const meta = SAUCE_INGREDIENTS_META[top.id];
                            return (
                              <div
                                key={top.id}
                                className="flex items-start justify-between gap-4 py-2.5 border-b border-[#F4F4F6] text-sm"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#111113]">
                                    {lang === 'ar' ? top.nameAr : top.nameEn}
                                  </div>
                                  {meta && (
                                    <div className="text-xs text-[#71717A] mt-0.5 leading-relaxed">
                                      {lang === 'ar' ? meta.ar : meta.en}
                                    </div>
                                  )}
                                </div>
                                <span className="font-mono-num font-bold text-[#111113] whitespace-nowrap shrink-0">
                                  {top.price ?? defaultToppingPrice} {t(lang, 'sarCode')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-[#5C5C62] pt-4">
                          {t(lang, 'noModifiersYet')}
                        </p>
                      )}
                    </div>
                  </section>
                );
              }

              const catProducts = filteredProducts.filter((p) => p.categoryId === category.id);
              if (catProducts.length === 0) return null;

              const catTitle = lang === 'ar' ? category.nameAr : category.nameEn;
              const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

              return (
                <section key={category.id} className="space-y-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[#E6E6E8]">
                    <div>
                      <h2 className="text-xl sm:text-2xl font-bold text-[#111113]">{catTitle}</h2>
                      {catSub && <p className="text-sm text-[#5C5C62] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="text-xs text-[#71717A] tabular-nums">
                      {catProducts.length}{' '}
                      {lang === 'ar' ? 'منتج' : catProducts.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {catProducts.map((product) => {
                      const title = lang === 'ar' ? product.nameAr : product.nameEn;
                      const secondary = lang === 'ar' ? product.nameEn : product.nameAr;
                      const description =
                        lang === 'ar' ? product.descriptionAr : product.descriptionEn;
                      const hasLinkedMods =
                        product.supportsModifiers ||
                        modifiers.some(
                          (m) => m.active && m.isApproved && m.productIds.includes(product.id)
                        );

                      return (
                        <article
                          key={product.id}
                          onClick={() => setSelectedProduct(product)}
                          className={`group bg-white border border-[#E6E6E8] rounded-xl overflow-hidden flex flex-col transition-all duration-150 cursor-pointer hover:-translate-y-0.5 hover:border-[#C4C4CA] ${
                            !product.available ? 'opacity-75' : ''
                          }`}
                        >
                          <ProductImage
                            src={product.imageUrl}
                            alt={title}
                            isPlaceholder={product.isPlaceholderImage}
                            lang={lang}
                            className="aspect-[4/3] w-full"
                          />

                          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                            <div>
                              {/* Clean unboxed typographic metadata (Zero-Pill discipline) */}
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[#5C5C62] mb-1.5">
                                {product.volumeMl !== null && (
                                  <span className="tabular-nums">
                                    {product.volumeApprox ? '~' : ''}
                                    {product.volumeMl} {t(lang, 'ml')}
                                  </span>
                                )}
                                {product.volumeMl !== null && <span aria-hidden="true">·</span>}
                                <span
                                  className={
                                    product.available
                                      ? 'text-[#111113] font-medium'
                                      : 'text-[#71717A] line-through'
                                  }
                                >
                                  {product.available
                                    ? t(lang, 'available')
                                    : t(lang, 'unavailable')}
                                </span>
                              </div>

                              <h3 className="text-lg font-bold text-[#111113] leading-snug">
                                {title}
                              </h3>
                              {secondary && secondary.toLowerCase() !== title.toLowerCase() && (
                                <p className="text-xs text-[#71717A] font-display mt-0.5">
                                  {secondary}
                                </p>
                              )}

                              {description && (
                                <p className="text-sm text-[#5C5C62] mt-2 line-clamp-2 leading-relaxed">
                                  {description}
                                </p>
                              )}
                            </div>

                            <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between gap-3">
                              {product.price !== null ? (
                                <div className="font-mono-num text-xl font-bold text-[#111113]">
                                  {product.price}{' '}
                                  <span className="text-xs font-semibold text-[#5C5C62]">
                                    {t(lang, 'sarCode')}
                                  </span>
                                </div>
                              ) : (
                                <div className="text-xs font-medium text-[#71717A]">
                                  {t(lang, 'priceAtCounter')}
                                </div>
                              )}

                              {hasLinkedMods && (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C5C62] group-hover:text-[#111113] transition-colors">
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                  <span>{t(lang, 'viewDetails')}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            {filteredProducts.length === 0 && activeCategoryId !== 'cat_toppings' && (
              <div className="bg-white border border-[#E6E6E8] rounded-xl p-10 text-center">
                <p className="text-sm text-[#5C5C62]">
                  {searchQuery.trim() ? t(lang, 'noSearchResults') : t(lang, 'emptyCategory')}
                </p>
              </div>
            )}
          </>
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="bg-white border-t border-[#E6E6E8] mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo lang={lang} heightClass="h-8" />
            <span className="text-sm font-semibold text-[#111113]">
              {t(lang, 'footerBuiltFor')}
            </span>
          </div>
          <p className="text-xs text-[#71717A]">
            © {new Date().getFullYear()} {t(lang, 'brandFull')} · {t(lang, 'footerRights')}
          </p>
        </div>
      </footer>

      {/* Product Detail & Modifier Selection Modal */}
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

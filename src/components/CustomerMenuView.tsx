import { useMemo, useState } from 'react';
import { Eye, Search, SlidersHorizontal, X } from 'lucide-react';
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

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111113] flex flex-col">
      {/* Draft Preview Banner (Admin preview only) */}
      {mode === 'preview' && (
        <div className="bg-[#111113] text-white px-4 py-2.5 sticky top-0 z-40">
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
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

      {/* Compact Digital Menu Header — Direct Menu Branding, Zero Website Chrome */}
      <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo lang={lang} heightClass="h-8 sm:h-9" className="shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-sm font-bold text-[#111113] truncate">
                {lang === 'ar' ? t(lang, 'brandAr') : t(lang, 'brandEn')}
              </div>
              <div className="text-[11px] text-[#71717A] truncate">
                {lang === 'ar' ? 'قائمة الطعام' : 'Digital Menu'}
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

      {/* Menu Category Strip & Instant Search */}
      <section className="bg-white border-b border-[#E6E6E8] md:sticky md:top-14 z-20">
        <div className="max-w-4xl mx-auto px-4 py-2.5 space-y-2.5">
          {/* Search Input */}
          <div className="relative">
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

          {/* Horizontal Category Tabs */}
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
              const rawLabel = lang === 'ar' ? cat.nameAr : cat.nameEn;
              const cleanTabLabel = rawLabel
                .replace(/\s*[–—\-·|]\s*~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
                .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
                .replace(/\s+~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
                .trim();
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

      {/* Main Digital Menu List */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-5 sm:py-6 space-y-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white border border-[#E6E6E8] rounded-xl p-3 flex items-center gap-3.5 animate-pulse"
              >
                <div className="w-24 h-24 rounded-lg bg-[#EEEEF0] shrink-0" />
                <div className="flex-1 space-y-2.5">
                  <div className="h-4 w-32 bg-[#EEEEF0] rounded" />
                  <div className="h-3 w-44 bg-[#EEEEF0] rounded" />
                  <div className="h-4 w-16 bg-[#EEEEF0] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {categoriesToRender.map((category) => {
              // Special Menu List for 60ml Sauce Cups / Extras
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
                  <section key={category.id} className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                          {catTitle}
                        </h2>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-sm font-bold text-[#111113] shrink-0">
                        {defaultToppingPrice} {t(lang, 'sarCode')}
                      </span>
                    </div>

                    <div className="bg-white border border-[#E6E6E8] rounded-xl px-4 py-2">
                      {approvedToppings.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-6 divide-y divide-[#F2F2F4]">
                          {approvedToppings.map((top) => {
                            const meta = SAUCE_INGREDIENTS_META[top.id];
                            return (
                              <div
                                key={top.id}
                                className="flex items-start justify-between gap-3 py-3 text-sm"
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
                        <p className="text-xs text-[#5C5C62] py-3">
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
                <section key={category.id} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#E6E6E8]">
                    <div>
                      <h2 className="text-base sm:text-lg font-bold text-[#111113]">{catTitle}</h2>
                      {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="text-[11px] text-[#71717A] tabular-nums shrink-0">
                      {catProducts.length}{' '}
                      {lang === 'ar' ? 'صنف' : catProducts.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  {/* Clean Restaurant Digital Menu Cards (Compact Horizontal Rows) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
                          className={`group bg-white border border-[#E6E6E8] hover:border-[#111113] rounded-xl p-3 flex items-stretch gap-3.5 transition-colors cursor-pointer ${
                            !product.available ? 'opacity-65' : ''
                          }`}
                        >
                          {/* Compact Appetizing Item Photo */}
                          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-lg overflow-hidden shrink-0 border border-[#F0F0F2]">
                            <ProductImage
                              src={product.imageUrl}
                              alt={title}
                              isPlaceholder={product.isPlaceholderImage}
                              lang={lang}
                              compact
                              className="w-full h-full"
                            />
                          </div>

                          {/* Menu Item Text & Price */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2 py-0.5">
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="text-base font-bold text-[#111113] leading-snug truncate">
                                    {title}
                                  </h3>
                                  {secondary && secondary.toLowerCase() !== title.toLowerCase() && (
                                    <p className="text-[11px] text-[#71717A] font-display truncate">
                                      {secondary}
                                    </p>
                                  )}
                                </div>
                                {product.volumeMl !== null && (
                                  <span className="text-[11px] font-mono-num text-[#71717A] whitespace-nowrap shrink-0">
                                    {product.volumeApprox ? '~' : ''}
                                    {product.volumeMl} {t(lang, 'ml')}
                                  </span>
                                )}
                              </div>

                              {description && (
                                <p className="text-xs text-[#5C5C62] mt-1.5 line-clamp-2 leading-relaxed">
                                  {description}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <div className="flex items-center gap-2">
                                {product.price !== null ? (
                                  <div className="font-mono-num text-base sm:text-lg font-bold text-[#111113]">
                                    {product.price}{' '}
                                    <span className="text-[11px] font-semibold text-[#5C5C62]">
                                      {t(lang, 'sarCode')}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-xs font-medium text-[#71717A]">
                                    {t(lang, 'priceAtCounter')}
                                  </span>
                                )}

                                {!product.available && (
                                  <span className="text-[11px] font-medium text-[#71717A] line-through">
                                    {t(lang, 'unavailable')}
                                  </span>
                                )}
                              </div>

                              {hasLinkedMods && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5C5C62] group-hover:text-[#111113] transition-colors shrink-0">
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>{lang === 'ar' ? 'خيارات' : 'Options'}</span>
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
              <div className="bg-white border border-[#E6E6E8] rounded-xl p-8 text-center">
                <p className="text-sm text-[#5C5C62]">
                  {searchQuery.trim() ? t(lang, 'noSearchResults') : t(lang, 'emptyCategory')}
                </p>
              </div>
            )}
          </>
        )}
      </main>

      {/* Minimal Menu Footnote */}
      <div className="py-5 text-center text-[11px] text-[#71717A] border-t border-[#ECECEE] bg-white">
        {t(lang, 'brandFull')} · {lang === 'ar' ? 'جميع الأسعار بالريال السعودي SAR' : 'All prices in SAR'}
      </div>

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

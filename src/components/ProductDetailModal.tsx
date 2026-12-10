import { useMemo } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type { Language, MenuCategory, MenuModifier, MenuProduct } from '../types/menu';
import { t } from '../i18n/translations';
import {
  DEFAULT_PRODUCT_IMAGES,
  OFFICIAL_SIGNATURE_EMPTY_PHOTO,
  PRODUCT_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
  SIGNATURE_CHOICE_INGREDIENTS_META,
} from '../catalog/defaultMenu';
import { ProductImage } from './ProductImage';

interface ProductDetailModalProps {
  product: MenuProduct | null;
  category: MenuCategory | undefined;
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  lang: Language;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  category,
  modifiers,
  defaultToppingPrice,
  lang,
  onClose,
}: ProductDetailModalProps) {
  const linkedModifiers = useMemo(() => {
    if (!product) return [];
    return modifiers
      .filter((m) => m.active && m.isApproved && m.productIds.includes(product.id))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [modifiers, product]);

  const flavors = useMemo(
    () => linkedModifiers.filter((m) => m.type === 'flavor'),
    [linkedModifiers]
  );
  const options = useMemo(
    () => linkedModifiers.filter((m) => m.type === 'option'),
    [linkedModifiers]
  );
  const toppings = useMemo(
    () => linkedModifiers.filter((m) => m.type === 'topping'),
    [linkedModifiers]
  );

  if (!product) return null;

  const isSignature = product.id === 'prod_signature' || product.categoryId === 'cat_signature';
  const productName = lang === 'ar' ? product.nameAr : product.nameEn;
  const secondaryName = lang === 'ar' ? product.nameEn : product.nameAr;
  const desc = lang === 'ar' ? product.descriptionAr : product.descriptionEn;
  const catName = category ? (lang === 'ar' ? category.nameAr : category.nameEn) : '';
  const allergen = PRODUCT_ALLERGENS_META[product.id];
  const currencyLabel = lang === 'ar' ? 'ر.س' : 'SAR';
  const hasDualSize =
    product.price !== null && product.largePrice !== null && product.largePrice !== undefined;

  const photoSrc =
    product.imageUrl && !product.isPlaceholderImage
      ? product.imageUrl
      : DEFAULT_PRODUCT_IMAGES[product.id] || product.imageUrl;
  const isPlaceholder =
    !photoSrc || (product.isPlaceholderImage && !DEFAULT_PRODUCT_IMAGES[product.id]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={productName}
    >
      <div
        className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative shrink-0 bg-[#F4F4F5]">
          {isSignature ? (
            <div className="grid grid-cols-2 gap-2 p-4 bg-[#F4F4F5] items-center justify-items-center">
              <img
                src={photoSrc}
                alt={productName}
                referrerPolicy="no-referrer"
                className="max-h-56 w-auto object-contain rounded-lg"
              />
              <img
                src={OFFICIAL_SIGNATURE_EMPTY_PHOTO}
                alt={lang === 'ar' ? 'شكل كوب السيقنتشر' : 'Signature cup & bowl container'}
                referrerPolicy="no-referrer"
                className="max-h-56 w-auto object-contain rounded-lg"
              />
            </div>
          ) : (
            <ProductImage
              src={photoSrc}
              alt={productName}
              isPlaceholder={isPlaceholder}
              lang={lang}
              className="aspect-[16/10] w-full"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="absolute top-3 end-3 w-10 h-10 rounded-full bg-white/95 text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Header & Price */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2 text-xs text-[#5C5C62] mb-1">
                {catName && <span>{catName}</span>}
                {product.volumeMl !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {product.volumeApprox ? '~' : ''}
                      {product.volumeMl} {t(lang, 'ml')}
                    </span>
                  </>
                )}
                {isSignature && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {lang === 'ar' ? 'الكاسة 700 مل / الصحن 500 مل' : '700 ml Cup / 500 ml Bowl'}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span
                  className={
                    product.available
                      ? 'text-[#111113] font-semibold'
                      : 'text-[#71717A] line-through'
                  }
                >
                  {product.available ? t(lang, 'available') : t(lang, 'unavailable')}
                </span>
              </div>
              <h2 className="text-2xl font-bold text-[#111113] leading-snug">{productName}</h2>
              {secondaryName && secondaryName.toLowerCase() !== productName.toLowerCase() && (
                <p className="text-sm text-[#5C5C62] font-display mt-0.5">{secondaryName}</p>
              )}
            </div>

            {!hasDualSize && (
              <div className="shrink-0 text-end">
                {product.price !== null ? (
                  <div className="font-mono-num text-2xl font-bold text-[#111113]">
                    {product.price}{' '}
                    <span className="text-sm font-semibold text-[#5C5C62]">{currencyLabel}</span>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-[#5C5C62]">
                    {t(lang, 'priceAtCounter')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dual Size Pricing Breakdown */}
          {hasDualSize && (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl p-3.5">
                <div className="text-xs text-[#71717A]">
                  {lang === 'ar' ? 'الحجم الصغير' : 'Small'} ({product.smallSizeLabel || '20 oz'})
                </div>
                <div className="font-mono-num text-xl font-bold text-[#111113] mt-1">
                  {product.price}{' '}
                  <span className="text-xs font-semibold text-[#5C5C62]">{currencyLabel}</span>
                </div>
              </div>
              <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl p-3.5">
                <div className="text-xs text-[#71717A]">
                  {lang === 'ar' ? 'الحجم الكبير' : 'Large'} ({product.largeSizeLabel || '26 oz'})
                </div>
                <div className="font-mono-num text-xl font-bold text-[#111113] mt-1">
                  {product.largePrice}{' '}
                  <span className="text-xs font-semibold text-[#5C5C62]">{currencyLabel}</span>
                </div>
              </div>
            </div>
          )}

          {desc && (
            <p className="text-sm text-[#3F3F46] leading-relaxed border-t border-[#F0F0F2] pt-4">
              {desc}
            </p>
          )}

          {/* Allergen Notice (when present) */}
          {allergen && (
            <div className="flex items-start gap-2.5 p-3.5 bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl text-xs text-[#3F3F46]">
              <AlertCircle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#111113]">
                  {lang === 'ar' ? 'مسببات الحساسية: ' : 'Allergens: '}
                </span>
                <span>{lang === 'ar' ? allergen.ar : allergen.en}</span>
              </div>
            </div>
          )}

          {/* Read-only list: Cups (700 ml) */}
          {flavors.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {isSignature
                    ? lang === 'ar'
                      ? 'الكوب (700 مل)'
                      : 'Cup (700 ml)'
                    : t(lang, 'flavorsTitle')}
                </h3>
                {isSignature && (
                  <span className="text-[11px] font-medium text-[#71717A]">
                    {lang === 'ar' ? 'ضمن كوب السيقنتشر' : 'Included'}
                  </span>
                )}
              </div>
              <div className="divide-y divide-[#F0F0F2] bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl px-4">
                {flavors.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  return (
                    <div
                      key={mod.id}
                      className="py-3 flex items-start justify-between gap-3 text-start"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#111113]">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {meta && (
                          <div className="text-xs text-[#71717A] mt-0.5 leading-relaxed">
                            {lang === 'ar' ? meta.ar : meta.en}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Read-only list: Bowls (500 ml) */}
          {options.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {isSignature
                    ? lang === 'ar'
                      ? 'الصحن (500 مل)'
                      : 'Bowl (500 ml)'
                    : t(lang, 'optionsTitle')}
                </h3>
                {isSignature && (
                  <span className="text-[11px] font-medium text-[#71717A]">
                    {lang === 'ar' ? 'ضمن كوب السيقنتشر' : 'Included'}
                  </span>
                )}
              </div>
              <div className="divide-y divide-[#F0F0F2] bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl px-4">
                {options.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  return (
                    <div
                      key={mod.id}
                      className="py-3 flex items-start justify-between gap-3 text-start"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#111113]">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {meta && (
                          <div className="text-xs text-[#71717A] mt-0.5 leading-relaxed">
                            {lang === 'ar' ? meta.ar : meta.en}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Read-only list: Sauce Cups (60 ml) */}
          {toppings.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {lang === 'ar' ? 'علب الصلصات (60 مل)' : 'Sauce Cups (60 ml)'}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A]">
                  {lang === 'ar'
                    ? `${defaultToppingPrice} ر.س للعلبة`
                    : `${defaultToppingPrice} SAR / cup`}
                </span>
              </div>
              <div className="divide-y divide-[#F0F0F2] bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl px-4">
                {toppings.map((mod) => {
                  const topPrice = mod.price ?? defaultToppingPrice;
                  const ingredients = SAUCE_INGREDIENTS_META[mod.id];
                  return (
                    <div
                      key={mod.id}
                      className="py-2.5 flex items-start justify-between gap-3 text-sm text-start"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#111113]">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {ingredients && (
                          <div className="text-[11px] text-[#71717A] mt-0.5">
                            {lang === 'ar' ? ingredients.ar : ingredients.en}
                          </div>
                        )}
                      </div>
                      <span className="font-mono-num text-xs font-semibold text-[#111113] shrink-0">
                        {topPrice} {currencyLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Clean Read-Only Footer */}
        <div className="px-5 sm:px-6 py-4 bg-[#FAFAFA] border-t border-[#E6E6E8] flex items-center justify-between gap-4 shrink-0">
          <div className="text-xs font-medium text-[#5C5C62]">
            {lang === 'ar' ? 'اطلب هذا الصنف مباشرة عند الكاشير' : 'Order this item at the cashier'}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-[#111113] text-white text-sm font-semibold rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}

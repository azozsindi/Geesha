import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import type {
  CartItem,
  Language,
  MenuCategory,
  MenuModifier,
  MenuProduct,
  OrderItemSize,
} from '../types/menu';
import { t } from '../i18n/translations';
import {
  DEFAULT_PRODUCT_IMAGES,
  OFFICIAL_SIGNATURE_EMPTY_PHOTO,
  PRODUCT_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
  SIGNATURE_CHOICE_INGREDIENTS_META,
} from '../catalog/defaultMenu';
import { ProductImage } from './ProductImage';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

interface ProductDetailModalProps {
  product: MenuProduct | null;
  category: MenuCategory | undefined;
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  lang: Language;
  orderingEnabled?: boolean;
  onAddToCart?: (item: CartItem) => void;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  category,
  modifiers,
  defaultToppingPrice,
  lang,
  orderingEnabled = true,
  onAddToCart,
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

  const [selectedSize, setSelectedSize] = useState<'small' | 'large'>('small');
  const [selectedCupId, setSelectedCupId] = useState<string>('');
  const [selectedBowlId, setSelectedBowlId] = useState<string>('');
  const [selectedSauceIds, setSelectedSauceIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!product) return;
    setSelectedSize('small');
    setSelectedCupId(flavors[0]?.id ?? '');
    setSelectedBowlId(options[0]?.id ?? '');
    setSelectedSauceIds([]);
    setQuantity(1);
  }, [product, flavors, options]);

  useBodyScrollLock(Boolean(product));

  if (!product) return null;

  const isSignature = product.id === 'prod_signature' || product.categoryId === 'cat_signature';
  const productName = lang === 'ar' ? product.nameAr : product.nameEn;
  const secondaryName = lang === 'ar' ? product.nameEn : product.nameAr;
  const desc = lang === 'ar' ? product.descriptionAr : product.descriptionEn;
  const catName = category ? (lang === 'ar' ? category.nameAr : category.nameEn) : '';
  const allergen = PRODUCT_ALLERGENS_META[product.id];
  const hasDualSize =
    product.price !== null && product.largePrice !== null && product.largePrice !== undefined;

  const photoSrc =
    product.imageUrl && !product.isPlaceholderImage
      ? product.imageUrl
      : DEFAULT_PRODUCT_IMAGES[product.id] || product.imageUrl;
  const isPlaceholder =
    !photoSrc || (product.isPlaceholderImage && !DEFAULT_PRODUCT_IMAGES[product.id]);

  const toggleSauce = (id: string) => {
    setSelectedSauceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const basePrice = hasDualSize
    ? selectedSize === 'large'
      ? product.largePrice ?? product.price ?? 0
      : product.price ?? 0
    : product.price ?? 0;

  const chosenSauces = toppings.filter((m) => selectedSauceIds.includes(m.id));
  const saucesTotal = chosenSauces.reduce(
    (sum, s) => sum + (s.price ?? defaultToppingPrice),
    0
  );
  const unitPrice = Number((basePrice + saucesTotal).toFixed(2));
  const totalPrice = Number((unitPrice * quantity).toFixed(2));

  const canOrder = orderingEnabled && Boolean(onAddToCart) && product.available && product.price !== null;

  const handleAdd = () => {
    if (!canOrder || !onAddToCart) return;

    const cupMod = flavors.find((m) => m.id === selectedCupId) ?? null;
    const bowlMod = options.find((m) => m.id === selectedBowlId) ?? null;
    const resolvedSize: OrderItemSize = hasDualSize ? selectedSize : 'standard';
    const sizeLabel = hasDualSize
      ? selectedSize === 'large'
        ? product.largeSizeLabel || '26 oz'
        : product.smallSizeLabel || '20 oz'
      : product.volumeMl !== null
      ? `${product.volumeApprox ? '~' : ''}${product.volumeMl} ml`
      : undefined;

    const sortedSauceIds = [...selectedSauceIds].sort();
    const cartKey = [
      'product',
      product.id,
      resolvedSize,
      cupMod?.id ?? '',
      bowlMod?.id ?? '',
      sortedSauceIds.join(','),
    ].join('|');

    onAddToCart({
      cartKey,
      kind: 'product',
      itemId: product.id,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      size: resolvedSize,
      sizeLabel,
      cupChoice: cupMod ? { id: cupMod.id, nameAr: cupMod.nameAr, nameEn: cupMod.nameEn } : null,
      bowlChoice: bowlMod
        ? { id: bowlMod.id, nameAr: bowlMod.nameAr, nameEn: bowlMod.nameEn }
        : null,
      extraSauces:
        chosenSauces.length > 0
          ? chosenSauces.map((s) => ({
              id: s.id,
              nameAr: s.nameAr,
              nameEn: s.nameEn,
              price: s.price ?? defaultToppingPrice,
            }))
          : undefined,
      unitPrice,
      quantity,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={productName}
    >
      <div
        className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[90dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative shrink-0 bg-[#F4F4F5]">
          {isSignature ? (
            <div className="grid grid-cols-2 gap-2 p-4 bg-[#F4F4F5] items-center justify-items-center">
              <img
                src={photoSrc}
                alt={productName}
                referrerPolicy="no-referrer"
                className="max-h-52 w-auto object-contain rounded-lg"
              />
              <img
                src={OFFICIAL_SIGNATURE_EMPTY_PHOTO}
                alt={lang === 'ar' ? 'شكل كوب السيقنتشر' : 'Signature cup & bowl container'}
                referrerPolicy="no-referrer"
                className="max-h-52 w-auto object-contain rounded-lg"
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

        <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5">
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
                  <div className="font-mono-num text-2xl font-bold text-[#111113] inline-flex items-center gap-1.5">
                    <span>{product.price}</span>
                    <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#5C5C62]" />
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-[#5C5C62]">
                    {t(lang, 'priceAtCounter')}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dual Size Selection (Small / Large) */}
          {hasDualSize && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#111113]">
                {lang === 'ar' ? 'اختر الحجم' : 'Choose Size'}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedSize('small')}
                  className={`text-start rounded-xl p-3.5 border transition-colors cursor-pointer ${
                    selectedSize === 'small'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                  }`}
                >
                  <div
                    className={`text-xs ${
                      selectedSize === 'small' ? 'text-white/75' : 'text-[#71717A]'
                    }`}
                  >
                    {lang === 'ar' ? 'صغير' : 'Small'} ({product.smallSizeLabel || '20 oz'})
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-center gap-1.5">
                    <span>{product.price}</span>
                    <SaudiRiyalSymbol
                      className={`h-[0.75em] w-auto ${
                        selectedSize === 'small' ? 'text-white/85' : 'text-[#5C5C62]'
                      }`}
                    />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSize('large')}
                  className={`text-start rounded-xl p-3.5 border transition-colors cursor-pointer ${
                    selectedSize === 'large'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                  }`}
                >
                  <div
                    className={`text-xs ${
                      selectedSize === 'large' ? 'text-white/75' : 'text-[#71717A]'
                    }`}
                  >
                    {lang === 'ar' ? 'كبير' : 'Large'} ({product.largeSizeLabel || '26 oz'})
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-center gap-1.5">
                    <span>{product.largePrice}</span>
                    <SaudiRiyalSymbol
                      className={`h-[0.75em] w-auto ${
                        selectedSize === 'large' ? 'text-white/85' : 'text-[#5C5C62]'
                      }`}
                    />
                  </div>
                </button>
              </div>
            </div>
          )}

          {desc && (
            <p className="text-sm text-[#3F3F46] leading-relaxed border-t border-[#F0F0F2] pt-4">
              {desc}
            </p>
          )}

          {/* Allergen Notice */}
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

          {/* Cup Choices (e.g. Signature Cup 700 ml) */}
          {flavors.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {isSignature
                    ? lang === 'ar'
                      ? 'اختر الكوب (700 مل)'
                      : 'Choose Cup (700 ml)'
                    : lang === 'ar'
                    ? 'اختر النكهة'
                    : 'Choose Flavor'}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A]">
                  {lang === 'ar' ? 'اختيار واحد' : 'Pick 1'}
                </span>
              </div>
              <div className="space-y-2">
                {flavors.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  const active = selectedCupId === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedCupId(mod.id)}
                      className={`w-full p-3.5 rounded-xl border flex items-start justify-between gap-3 text-start transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111113] text-white border-[#111113]'
                          : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {meta && (
                          <div
                            className={`text-xs mt-0.5 leading-relaxed ${
                              active ? 'text-white/75' : 'text-[#71717A]'
                            }`}
                          >
                            {lang === 'ar' ? meta.ar : meta.en}
                          </div>
                        )}
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                          active ? 'bg-white text-[#111113] border-white' : 'border-[#D4D4D8]'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bowl Choices (e.g. Signature Cup 500 ml) */}
          {options.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {isSignature
                    ? lang === 'ar'
                      ? 'اختر الصحن (500 مل)'
                      : 'Choose Bowl (500 ml)'
                    : t(lang, 'optionsTitle')}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A]">
                  {lang === 'ar' ? 'اختيار واحد' : 'Pick 1'}
                </span>
              </div>
              <div className="space-y-2">
                {options.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  const active = selectedBowlId === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedBowlId(mod.id)}
                      className={`w-full p-3.5 rounded-xl border flex items-start justify-between gap-3 text-start transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111113] text-white border-[#111113]'
                          : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {meta && (
                          <div
                            className={`text-xs mt-0.5 leading-relaxed ${
                              active ? 'text-white/75' : 'text-[#71717A]'
                            }`}
                          >
                            {lang === 'ar' ? meta.ar : meta.en}
                          </div>
                        )}
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                          active ? 'bg-white text-[#111113] border-white' : 'border-[#D4D4D8]'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Extra Sauce Cups (60 ml) */}
          {toppings.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113]">
                  {lang === 'ar' ? 'إضافة علب صلصات (اختياري)' : 'Add Extra Sauce Cups (Optional)'}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A] inline-flex items-center gap-1">
                  <span>+{defaultToppingPrice}</span>
                  <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                </span>
              </div>
              <div className="space-y-2">
                {toppings.map((mod) => {
                  const topPrice = mod.price ?? defaultToppingPrice;
                  const ingredients = SAUCE_INGREDIENTS_META[mod.id];
                  const active = selectedSauceIds.includes(mod.id);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => toggleSauce(mod.id)}
                      className={`w-full p-3 rounded-xl border flex items-start justify-between gap-3 text-sm text-start transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111113] text-white border-[#111113]'
                          : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold">
                          {lang === 'ar' ? mod.nameAr : mod.nameEn}
                        </div>
                        {ingredients && (
                          <div
                            className={`text-[11px] mt-0.5 ${
                              active ? 'text-white/75' : 'text-[#71717A]'
                            }`}
                          >
                            {lang === 'ar' ? ingredients.ar : ingredients.en}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-xs font-semibold inline-flex items-center gap-1">
                          <span>+{topPrice}</span>
                          <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                        </span>
                        <span
                          className={`w-5 h-5 rounded border flex items-center justify-center ${
                            active ? 'bg-white text-[#111113] border-white' : 'border-[#D4D4D8]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Add-to-Order Footer */}
        <div className="px-5 sm:px-6 py-4 bg-[#FAFAFA] border-t border-[#E6E6E8] flex items-center justify-between gap-3 shrink-0">
          {canOrder ? (
            <>
              <div className="flex items-center gap-1.5 bg-white border border-[#E6E6E8] rounded-lg p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label={lang === 'ar' ? 'تقليل الكمية' : 'Decrease quantity'}
                  className="w-8 h-8 rounded-md hover:bg-[#F4F4F5] flex items-center justify-center text-[#111113] cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="font-mono-num w-7 text-center text-sm font-bold text-[#111113]">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                  aria-label={lang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
                  className="w-8 h-8 rounded-md hover:bg-[#F4F4F5] flex items-center justify-center text-[#111113] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleAdd}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] text-white text-sm font-bold rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span className="inline-flex items-center gap-1">
                  <span>
                    {lang === 'ar'
                      ? `إضافة للطلب · ${totalPrice}`
                      : `Add to Order · ${totalPrice}`}
                  </span>
                  <SaudiRiyalSymbol className="h-[0.92em] w-auto" />
                </span>
              </button>
            </>
          ) : (
            <>
              <div className="text-xs font-medium text-[#5C5C62]">
                {!product.available
                  ? t(lang, 'unavailable')
                  : lang === 'ar'
                  ? 'وضع المعاينة'
                  : 'Preview Mode'}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 bg-[#111113] text-white text-sm font-semibold rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {t(lang, 'close')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import type {
  CartItem,
  Language,
  MenuCategory,
  MenuModifier,
  MenuProduct,
  OrderItemSize,
  PromoBoardConfig,
} from '../types/menu';
import { t } from '../i18n/translations';
import {
  DEFAULT_PRODUCT_IMAGES,
  SAUCE_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
  SIGNATURE_CHOICE_INGREDIENTS_META,
  resolveModifierImage,
  resolveProductAllergens,
  resolveProductImageAlt,
  resolveSignatureComboImage,
} from '../catalog/defaultMenu';
import { ProductImage } from './ProductImage';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';
import {
  formatCategoryName,
  formatDisplayName,
  formatFoodSizeLabel,
  formatMenuDescription,
  formatProductPortion,
} from '../lib/formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  SIGNATURE_PRODUCT_ID,
  formatSar,
  resolveItemPricing,
  roundSar,
} from '../lib/pricing';

interface ProductDetailModalProps {
  product: MenuProduct | null;
  category: MenuCategory | undefined;
  products?: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  promoBoard?: PromoBoardConfig | null;
  lang: Language;
  orderingEnabled?: boolean;
  initialSize?: 'small' | 'large';
  initialCupId?: string;
  initialBowlId?: string;
  initialSauceIds?: string[];
  initialQuantity?: number;
  submitLabel?: string;
  zIndexClass?: string;
  onAddToCart?: (item: CartItem) => void;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  category,
  products = [],
  modifiers,
  defaultToppingPrice,
  promoBoard = null,
  lang,
  orderingEnabled = true,
  initialSize,
  initialCupId,
  initialBowlId,
  initialSauceIds,
  initialQuantity,
  submitLabel,
  zIndexClass = 'z-50',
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
  const [lastSelectedSauceId, setLastSelectedSauceId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);

  const initialSauceKey = initialSauceIds ? initialSauceIds.join(',') : '';

  useEffect(() => {
    if (!product) return;
    setSelectedSize(initialSize === 'large' ? 'large' : 'small');
    const matchedCup =
      initialCupId && flavors.some((f) => f.id === initialCupId) ? initialCupId : flavors[0]?.id ?? '';
    const matchedBowl =
      initialBowlId && options.some((o) => o.id === initialBowlId)
        ? initialBowlId
        : options[0]?.id ?? '';
    const validSauces = initialSauceIds
      ? initialSauceIds.filter((id) => toppings.some((t) => t.id === id))
      : [];
    setSelectedCupId(matchedCup);
    setSelectedBowlId(matchedBowl);
    setSelectedSauceIds(validSauces);
    setLastSelectedSauceId(validSauces.length > 0 ? validSauces[validSauces.length - 1] : null);
    setQuantity(
      typeof initialQuantity === 'number' && initialQuantity >= 1
        ? Math.min(20, Math.floor(initialQuantity))
        : 1
    );
  }, [product, flavors, options, toppings, initialSize, initialCupId, initialBowlId, initialSauceKey, initialQuantity]);

  useBodyScrollLock(Boolean(product));
  useEscapeKey(Boolean(product), onClose);

  if (!product) return null;

  const isSignature = product.id === 'prod_signature' || product.categoryId === 'cat_signature';
  const productName = isSignature
    ? SIGNATURE_BILINGUAL_TITLE
    : formatDisplayName(lang === 'ar' ? product.nameAr : product.nameEn);
  const rawDesc = lang === 'ar' ? product.descriptionAr : product.descriptionEn;
  const desc = formatMenuDescription(rawDesc, lang, product.id);
  const catName = category
    ? formatCategoryName(lang === 'ar' ? category.nameAr : category.nameEn, lang)
    : '';
  const allergen = resolveProductAllergens(product);
  const hasDualSize =
    product.price !== null && product.largePrice !== null && product.largePrice !== undefined;
  const singlePortion = !hasDualSize ? formatProductPortion(product, lang) : '';

  const smallPortionLabel = formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang);
  const largePortionLabel = formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang);

  const photoSrc =
    product.imageUrl && !product.isPlaceholderImage
      ? product.imageUrl
      : DEFAULT_PRODUCT_IMAGES[product.id] || product.imageUrl;
  const isPlaceholder =
    !photoSrc || (product.isPlaceholderImage && !DEFAULT_PRODUCT_IMAGES[product.id]);

  const activeCupMod = flavors.find((m) => m.id === selectedCupId) ?? flavors[0] ?? null;
  const activeBowlMod = options.find((m) => m.id === selectedBowlId) ?? options[0] ?? null;
  const lastSauceMod = lastSelectedSauceId
    ? toppings.find((m) => m.id === lastSelectedSauceId && selectedSauceIds.includes(m.id)) ?? null
    : null;

  const signatureComboPhoto = isSignature
    ? resolveSignatureComboImage(activeCupMod, activeBowlMod, photoSrc)
    : photoSrc;

  // For non-signature items, switch hero photo whenever a chosen flavor/option/sauce has its own image
  const customChoiceMod = [activeCupMod, activeBowlMod, lastSauceMod].find(
    (m) => m && m.imageUrl && m.imageUrl.trim()
  );
  const resolvedVariantPhoto =
    (customChoiceMod && customChoiceMod.imageUrl?.trim()) ||
    (!isSignature && activeCupMod ? resolveModifierImage(activeCupMod, products) : '') ||
    (!isSignature && activeBowlMod ? resolveModifierImage(activeBowlMod, products) : '') ||
    photoSrc;
  const activeHeroBadge =
    customChoiceMod
      ? formatDisplayName(lang === 'ar' ? customChoiceMod.nameAr : customChoiceMod.nameEn)
      : activeCupMod && !isSignature
      ? formatDisplayName(lang === 'ar' ? activeCupMod.nameAr : activeCupMod.nameEn)
      : hasDualSize
      ? selectedSize === 'large'
        ? `${lang === 'ar' ? 'كبير' : 'Large'} · ${largePortionLabel}`
        : `${lang === 'ar' ? 'صغير' : 'Small'} · ${smallPortionLabel}`
      : '';

  const toggleSauce = (id: string) => {
    setSelectedSauceIds((prev) => {
      if (prev.includes(id)) {
        if (lastSelectedSauceId === id) setLastSelectedSauceId(null);
        return prev.filter((item) => item !== id);
      }
      setLastSelectedSauceId(id);
      return [...prev, id];
    });
  };

  const isSigProduct = product.id === SIGNATURE_PRODUCT_ID;
  const smallPriceInfo = resolveItemPricing(product.price ?? 0, promoBoard, {
    isSignatureCup: isSigProduct,
  });
  const largePriceInfo = resolveItemPricing(product.largePrice ?? product.price ?? 0, promoBoard, {
    isSignatureCup: isSigProduct,
  });
  const activeBasePriceInfo = hasDualSize
    ? selectedSize === 'large'
      ? largePriceInfo
      : smallPriceInfo
    : smallPriceInfo;
  const defaultSaucePriceInfo = resolveItemPricing(defaultToppingPrice, promoBoard);

  const chosenSauces = toppings.filter((m) => selectedSauceIds.includes(m.id));
  const saucesFinalTotal = roundSar(
    chosenSauces.reduce(
      (sum, s) => sum + resolveItemPricing(s.price ?? defaultToppingPrice, promoBoard).finalPrice,
      0
    )
  );
  const saucesOriginalTotal = roundSar(
    chosenSauces.reduce(
      (sum, s) =>
        sum + resolveItemPricing(s.price ?? defaultToppingPrice, promoBoard).originalPrice,
      0
    )
  );
  const unitPrice = roundSar(activeBasePriceInfo.finalPrice + saucesFinalTotal);
  const originalUnitPrice = roundSar(activeBasePriceInfo.originalPrice + saucesOriginalTotal);
  const totalPrice = roundSar(unitPrice * quantity);
  const originalTotalPrice = roundSar(originalUnitPrice * quantity);
  const hasLineDiscount = originalTotalPrice > totalPrice;

  const canOrder = orderingEnabled && Boolean(onAddToCart) && product.available && product.price !== null;

  const handleAdd = () => {
    if (!canOrder || !onAddToCart) return;

    const cupMod = flavors.find((m) => m.id === selectedCupId) ?? null;
    const bowlMod = options.find((m) => m.id === selectedBowlId) ?? null;
    const resolvedSize: OrderItemSize = hasDualSize ? selectedSize : 'standard';
    const sizeLabel = hasDualSize
      ? selectedSize === 'large'
        ? largePortionLabel
        : smallPortionLabel
      : formatProductPortion(product, lang) || undefined;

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
      nameAr: formatDisplayName(product.nameAr),
      nameEn: formatDisplayName(product.nameEn),
      size: resolvedSize,
      sizeLabel,
      cupChoice: cupMod
        ? {
            id: cupMod.id,
            nameAr: formatDisplayName(cupMod.nameAr),
            nameEn: formatDisplayName(cupMod.nameEn),
          }
        : null,
      bowlChoice: bowlMod
        ? {
            id: bowlMod.id,
            nameAr: formatDisplayName(bowlMod.nameAr),
            nameEn: formatDisplayName(bowlMod.nameEn),
          }
        : null,
      extraSauces:
        chosenSauces.length > 0
          ? chosenSauces.map((s) => {
              const sp = resolveItemPricing(s.price ?? defaultToppingPrice, promoBoard);
              return {
                id: s.id,
                nameAr: formatDisplayName(s.nameAr),
                nameEn: formatDisplayName(s.nameEn),
                price: sp.finalPrice,
                originalPrice: sp.originalPrice,
              };
            })
          : undefined,
      unitPrice,
      originalUnitPrice,
      quantity,
    });
    onClose();
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={productName}
    >
      <div
        className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Slim Non-Scrolling Modal Header Bar (always accessible close button, never overlaps price/photo) */}
        <div className="px-4 sm:px-6 py-3 bg-white border-b border-[#F0F0F2] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center flex-wrap gap-1.5 text-xs text-[#5C5C62] min-w-0">
            {catName && <span className="font-semibold text-[#111113] truncate">{catName}</span>}
            {singlePortion && (
              <>
                {catName && <span aria-hidden="true">·</span>}
                <span className="font-mono-num whitespace-nowrap">{singlePortion}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={
                product.available
                  ? 'text-emerald-700 font-semibold whitespace-nowrap'
                  : 'text-[#71717A] line-through whitespace-nowrap'
              }
            >
              {product.available ? t(lang, 'available') : t(lang, 'unavailable')}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="w-9 h-9 rounded-full bg-[#FAFAFA] text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unified Scrollable Content Area */}
        <div className="flex-1 min-h-0 px-4 pt-4 pb-8 sm:px-6 sm:pt-5 sm:pb-8 overflow-y-auto overscroll-contain space-y-4">
          {/* Compact 4:5 Product Photo + Title, Live Choice Summary & Price */}
          <div className="flex items-start gap-3.5 sm:gap-4">
            <div className="relative w-24 sm:w-28 aspect-[4/5] rounded-xl overflow-hidden bg-[#EAE4DA] border border-[#E6E6E8] shrink-0">
              {isSignature ? (
                <ProductImage
                  src={signatureComboPhoto}
                  alt={
                    activeCupMod && activeBowlMod
                      ? `${productName} — ${
                          lang === 'ar'
                            ? `${formatDisplayName(activeCupMod.nameAr)} + ${formatDisplayName(activeBowlMod.nameAr)}`
                            : `${formatDisplayName(activeCupMod.nameEn)} + ${formatDisplayName(activeBowlMod.nameEn)}`
                        }`
                      : productName
                  }
                  lang={lang}
                  priority
                  sizesPreset="modal"
                  className="w-full h-full"
                />
              ) : (
                <ProductImage
                  key={resolvedVariantPhoto}
                  src={resolvedVariantPhoto}
                  alt={resolveProductImageAlt(product, productName, lang)}
                  isPlaceholder={isPlaceholder && !resolvedVariantPhoto}
                  lang={lang}
                  priority
                  sizesPreset="modal"
                  className="w-full h-full"
                />
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold text-[#111113] leading-snug">
                {productName}
              </h2>

              {!hasDualSize && (
                <div className="space-y-0.5">
                  {product.price !== null ? (
                    <>
                      <div className="font-mono-num text-xl sm:text-2xl font-bold text-[#111113] inline-flex items-baseline gap-2.5 flex-wrap">
                        {smallPriceInfo.isDiscounted && (
                          <bdi
                            dir="ltr"
                            className="text-base sm:text-xl font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                          >
                            {formatSar(smallPriceInfo.originalPrice)}
                          </bdi>
                        )}
                        <span className="inline-flex items-center gap-1.5">
                          <bdi dir="ltr">{formatSar(smallPriceInfo.finalPrice)}</bdi>
                          <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#5C5C62]" />
                        </span>
                      </div>
                      {smallPriceInfo.isDiscounted && (
                        <div className="text-[11px] font-bold text-emerald-700 leading-snug">
                          {lang === 'ar'
                            ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${smallPriceInfo.discountPercent}%`
                            : `${LAUNCH_CAMPAIGN_LABEL.en} · ${smallPriceInfo.discountPercent}% OFF`}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-xs font-semibold text-[#5C5C62]">
                      {t(lang, 'priceAtCounter')}
                    </div>
                  )}
                </div>
              )}

              {isSignature && (activeCupMod || activeBowlMod) && (
                <div className="pt-1">
                  <div className="px-2.5 py-1 rounded-lg bg-[#111113] text-white text-[11px] sm:text-xs font-semibold inline-flex items-center flex-wrap gap-x-1.5 gap-y-0.5 max-w-full">
                    {activeCupMod && (
                      <span>
                        {lang === 'ar'
                          ? `المشروب: ${formatDisplayName(activeCupMod.nameAr)}`
                          : `Drink: ${formatDisplayName(activeCupMod.nameEn)}`}
                      </span>
                    )}
                    {activeCupMod && activeBowlMod && <span aria-hidden="true">·</span>}
                    {activeBowlMod && (
                      <span>
                        {lang === 'ar'
                          ? `الصحن: ${formatDisplayName(activeBowlMod.nameAr)}`
                          : `Bowl: ${formatDisplayName(activeBowlMod.nameEn)}`}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {!isSignature && activeHeroBadge && (
                <div className="pt-0.5">
                  <span className="inline-block px-2.5 py-1 rounded-lg bg-[#F4F4F5] border border-[#E6E6E8] text-[#111113] text-[11px] sm:text-xs font-semibold">
                    {activeHeroBadge}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Dual Size Selection (Small / Large) */}
          {hasDualSize && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#111113]">
                  {lang === 'ar' ? 'اختر الحجم' : 'Choose Size'}
                </div>
                {smallPriceInfo.isDiscounted && (
                  <span className="text-[11px] font-bold text-emerald-700 leading-snug">
                    {lang === 'ar'
                      ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${smallPriceInfo.discountPercent}%`
                      : `${LAUNCH_CAMPAIGN_LABEL.en} · ${smallPriceInfo.discountPercent}% OFF`}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedSize('small')}
                  className={`text-start rounded-xl p-3 border transition-colors cursor-pointer ${
                    selectedSize === 'small'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                  }`}
                >
                  <div
                    className={`text-xs flex items-center flex-wrap gap-1 ${
                      selectedSize === 'small' ? 'text-white/80' : 'text-[#5C5C62]'
                    }`}
                  >
                    <span className="font-semibold">{lang === 'ar' ? 'صغير' : 'Small'}</span>
                    <span className="opacity-85">({smallPortionLabel})</span>
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-baseline gap-2 flex-wrap">
                    {smallPriceInfo.isDiscounted && (
                      <bdi
                        dir="ltr"
                        className={`text-base font-medium line-through decoration-[1px] px-0.5 ${
                          selectedSize === 'small'
                            ? 'text-red-300 decoration-red-300/80'
                            : 'text-red-600/90 decoration-red-600/75'
                        }`}
                      >
                        {formatSar(smallPriceInfo.originalPrice)}
                      </bdi>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <bdi dir="ltr">{formatSar(smallPriceInfo.finalPrice)}</bdi>
                      <SaudiRiyalSymbol
                        className={`h-[0.75em] w-auto ${
                          selectedSize === 'small' ? 'text-white/85' : 'text-[#5C5C62]'
                        }`}
                      />
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedSize('large')}
                  className={`text-start rounded-xl p-3 border transition-colors cursor-pointer ${
                    selectedSize === 'large'
                      ? 'bg-[#111113] text-white border-[#111113]'
                      : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                  }`}
                >
                  <div
                    className={`text-xs flex items-center flex-wrap gap-1 ${
                      selectedSize === 'large' ? 'text-white/80' : 'text-[#5C5C62]'
                    }`}
                  >
                    <span className="font-semibold">{lang === 'ar' ? 'كبير' : 'Large'}</span>
                    <span className="opacity-85">({largePortionLabel})</span>
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-baseline gap-2 flex-wrap">
                    {largePriceInfo.isDiscounted && (
                      <bdi
                        dir="ltr"
                        className={`text-base font-medium line-through decoration-[1px] px-0.5 ${
                          selectedSize === 'large'
                            ? 'text-red-300 decoration-red-300/80'
                            : 'text-red-600/90 decoration-red-600/75'
                        }`}
                      >
                        {formatSar(largePriceInfo.originalPrice)}
                      </bdi>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <bdi dir="ltr">{formatSar(largePriceInfo.finalPrice)}</bdi>
                      <SaudiRiyalSymbol
                        className={`h-[0.75em] w-auto ${
                          selectedSize === 'large' ? 'text-white/85' : 'text-[#5C5C62]'
                        }`}
                      />
                    </span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {desc && (
            <p className="text-sm text-[#3F3F46] leading-relaxed border-t border-[#F0F0F2] pt-3">
              {desc}
            </p>
          )}

          {/* Allergen Notice — always fully visible above the sticky footer on initial open */}
          {allergen && (
            <div className="flex items-start gap-2.5 p-3 sm:p-3.5 bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl text-xs text-[#3F3F46] leading-relaxed">
              <AlertCircle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-[#111113] me-1">
                  {lang === 'ar' ? 'مسببات الحساسية:' : 'Allergens:'}
                </span>{' '}
                <span>{lang === 'ar' ? allergen.ar : allergen.en}</span>
              </div>
            </div>
          )}

          {/* Drink Choices (e.g. Signature Cup 700 ml) */}
          {flavors.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113] inline-flex items-center gap-1">
                  {isSignature ? (
                    <>
                      <span>{lang === 'ar' ? 'اختر المشروب' : 'Choose Drink'}</span>
                      <span className="text-xs font-medium text-[#5C5C62]">
                        (<bdi dir="ltr">700</bdi> {t(lang, 'ml')})
                      </span>
                    </>
                  ) : (
                    <span>{lang === 'ar' ? 'اختر النكهة' : 'Choose Flavor'}</span>
                  )}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A]">
                  {lang === 'ar' ? 'اختيار واحد' : 'Pick 1'}
                </span>
              </div>
              <div className="space-y-2">
                {flavors.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  const active = selectedCupId === mod.id;
                  const modImg = resolveModifierImage(mod, products);
                  const modLabel = formatDisplayName(lang === 'ar' ? mod.nameAr : mod.nameEn);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedCupId(mod.id)}
                      className={`w-full p-3 rounded-xl border flex items-center justify-between gap-3 text-start transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111113] text-white border-[#111113]'
                          : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {modImg && (
                          <img
                            src={modImg}
                            alt={modLabel}
                            referrerPolicy="no-referrer"
                            className={`w-11 h-11 rounded-lg object-cover shrink-0 border ${
                              active ? 'border-white/30' : 'border-[#E6E6E8]'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">{modLabel}</div>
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
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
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

          {/* Bowl Choices (e.g. Signature Cup Bowl) */}
          {options.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113] inline-flex items-center gap-1">
                  {isSignature ? (
                    <span>{lang === 'ar' ? 'اختر الصحن' : 'Choose Bowl'}</span>
                  ) : (
                    <span>{t(lang, 'optionsTitle')}</span>
                  )}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A]">
                  {lang === 'ar' ? 'اختيار واحد' : 'Pick 1'}
                </span>
              </div>
              <div className="space-y-2">
                {options.map((mod) => {
                  const meta = SIGNATURE_CHOICE_INGREDIENTS_META[mod.id];
                  const active = selectedBowlId === mod.id;
                  const modImg = resolveModifierImage(mod, products);
                  const modLabel = formatDisplayName(lang === 'ar' ? mod.nameAr : mod.nameEn);
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedBowlId(mod.id)}
                      className={`w-full p-3 rounded-xl border flex items-center justify-between gap-3 text-start transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111113] text-white border-[#111113]'
                          : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {modImg && (
                          <img
                            src={modImg}
                            alt={modLabel}
                            referrerPolicy="no-referrer"
                            className={`w-11 h-11 rounded-lg object-cover shrink-0 border ${
                              active ? 'border-white/30' : 'border-[#E6E6E8]'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">{modLabel}</div>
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
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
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
                  {lang === 'ar' ? 'إضافة صلصات (اختياري)' : 'Add Extra Sauces (Optional)'}
                </h3>
                <span className="text-xs font-medium text-[#71717A] inline-flex items-baseline gap-1.5">
                  {defaultSaucePriceInfo.isDiscounted && (
                    <bdi
                      dir="ltr"
                      className="font-mono-num text-xs font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                    >
                      +{formatSar(defaultSaucePriceInfo.originalPrice)}
                    </bdi>
                  )}
                  <span className="inline-flex items-center gap-1 font-semibold text-[#111113]">
                    <bdi dir="ltr" className="font-mono-num">
                      +{formatSar(defaultSaucePriceInfo.finalPrice)}
                    </bdi>
                    <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                  </span>
                </span>
              </div>
              <div className="space-y-2">
                {toppings.map((mod) => {
                  const saucePriceInfo = resolveItemPricing(
                    mod.price ?? defaultToppingPrice,
                    promoBoard
                  );
                  const ingredients = SAUCE_INGREDIENTS_META[mod.id];
                  const sauceAllergen = SAUCE_ALLERGENS_META[mod.id];
                  const active = selectedSauceIds.includes(mod.id);
                  const modLabel = formatDisplayName(lang === 'ar' ? mod.nameAr : mod.nameEn);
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
                        <div className="font-semibold">{modLabel}</div>
                        {ingredients && (
                          <div
                            className={`text-[11px] mt-0.5 ${
                              active ? 'text-white/75' : 'text-[#71717A]'
                            }`}
                          >
                            {lang === 'ar' ? ingredients.ar : ingredients.en}
                          </div>
                        )}
                        {sauceAllergen && (
                          <div
                            className={`text-[11px] mt-0.5 ${
                              active ? 'text-white/80' : 'text-[#5C5C62]'
                            }`}
                          >
                            <span className="font-semibold me-1">
                              {lang === 'ar' ? 'الحساسية:' : 'Allergens:'}
                            </span>{' '}
                            {lang === 'ar' ? sauceAllergen.ar : sauceAllergen.en}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-xs sm:text-sm font-semibold inline-flex items-baseline gap-1.5">
                          {saucePriceInfo.isDiscounted && (
                            <bdi
                              dir="ltr"
                              className={`text-xs font-medium line-through decoration-[1px] px-0.5 ${
                                active
                                  ? 'text-red-300 decoration-red-300/80'
                                  : 'text-red-600/90 decoration-red-600/75'
                              }`}
                            >
                              {formatSar(saucePriceInfo.originalPrice)}
                            </bdi>
                          )}
                          <span className="inline-flex items-center gap-0.5">
                            <bdi dir="ltr">+{formatSar(saucePriceInfo.finalPrice)}</bdi>
                            <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                          </span>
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
        <div className="px-5 sm:px-6 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-[#FAFAFA] border-t border-[#E6E6E8] flex items-center justify-between gap-3 shrink-0">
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
                <span className="inline-flex items-baseline gap-1.5">
                  <span>{submitLabel || (lang === 'ar' ? 'إضافة للطلب' : 'Add to Order')}</span>
                  <span aria-hidden="true">·</span>
                  {hasLineDiscount && (
                    <bdi
                      dir="ltr"
                      className="font-mono-num text-sm font-medium text-red-300 line-through decoration-red-300/80 decoration-[1px] px-0.5"
                    >
                      {formatSar(originalTotalPrice)}
                    </bdi>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <bdi dir="ltr" className="font-mono-num">
                      {formatSar(totalPrice)}
                    </bdi>
                    <SaudiRiyalSymbol className="h-[0.92em] w-auto" />
                  </span>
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

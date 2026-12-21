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
  resolveModifierImage,
} from '../catalog/defaultMenu';
import { ProductImage } from './ProductImage';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';
import { formatFoodSizeLabel, formatMenuDescription } from '../lib/formatters';

interface ProductDetailModalProps {
  product: MenuProduct | null;
  category: MenuCategory | undefined;
  products?: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  lang: Language;
  orderingEnabled?: boolean;
  initialCupId?: string;
  initialBowlId?: string;
  onAddToCart?: (item: CartItem) => void;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  category,
  products = [],
  modifiers,
  defaultToppingPrice,
  lang,
  orderingEnabled = true,
  initialCupId,
  initialBowlId,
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
  const [sigPreviewMode, setSigPreviewMode] = useState<'combo' | 'official'>('combo');
  const [lastChangedSlot, setLastChangedSlot] = useState<'cup' | 'bowl' | null>(null);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!product) return;
    setSelectedSize('small');
    const matchedCup =
      initialCupId && flavors.some((f) => f.id === initialCupId) ? initialCupId : flavors[0]?.id ?? '';
    const matchedBowl =
      initialBowlId && options.some((o) => o.id === initialBowlId)
        ? initialBowlId
        : options[0]?.id ?? '';
    setSelectedCupId(matchedCup);
    setSelectedBowlId(matchedBowl);
    setSelectedSauceIds([]);
    setLastSelectedSauceId(null);
    setSigPreviewMode('combo');
    setLastChangedSlot(null);
    setQuantity(1);
  }, [product, flavors, options, initialCupId, initialBowlId]);

  useBodyScrollLock(Boolean(product));
  useEscapeKey(Boolean(product), onClose);

  if (!product) return null;

  const isSignature = product.id === 'prod_signature' || product.categoryId === 'cat_signature';
  const productName = lang === 'ar' ? product.nameAr : product.nameEn;
  const secondaryName = lang === 'ar' ? product.nameEn : product.nameAr;
  const rawDesc = lang === 'ar' ? product.descriptionAr : product.descriptionEn;
  const desc = formatMenuDescription(rawDesc, lang, product.id);
  const catName = category ? (lang === 'ar' ? category.nameAr : category.nameEn) : '';
  const allergen = PRODUCT_ALLERGENS_META[product.id];
  const hasDualSize =
    product.price !== null && product.largePrice !== null && product.largePrice !== undefined;

  const smallPortionLabel = formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang);
  const largePortionLabel = formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang);

  const photoSrc =
    product.imageUrl && !product.isPlaceholderImage
      ? product.imageUrl
      : DEFAULT_PRODUCT_IMAGES[product.id] || product.imageUrl;
  const isPlaceholder =
    !photoSrc || (product.isPlaceholderImage && !DEFAULT_PRODUCT_IMAGES[product.id]);

  const activeCupMod = flavors.find((m) => m.id === selectedCupId) ?? null;
  const activeBowlMod = options.find((m) => m.id === selectedBowlId) ?? null;
  const lastSauceMod = lastSelectedSauceId
    ? toppings.find((m) => m.id === lastSelectedSauceId && selectedSauceIds.includes(m.id)) ?? null
    : null;

  const activeCupPhoto = resolveModifierImage(activeCupMod, products) || photoSrc;
  const activeBowlPhoto =
    resolveModifierImage(activeBowlMod, products) || OFFICIAL_SIGNATURE_EMPTY_PHOTO;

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
      ? lang === 'ar'
        ? customChoiceMod.nameAr
        : customChoiceMod.nameEn
      : activeCupMod && !isSignature
      ? lang === 'ar'
        ? activeCupMod.nameAr
        : activeCupMod.nameEn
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
        ? largePortionLabel
        : smallPortionLabel
      : product.volumeMl !== null
      ? `${product.volumeApprox ? '~' : ''}${product.volumeMl} ${t(lang, 'ml')}`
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
            <div className="p-3.5 sm:p-4 bg-[#F4F4F5] space-y-2.5">
              {sigPreviewMode === 'combo' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div
                    className={`relative aspect-[4/3] rounded-xl overflow-hidden bg-white border transition-all duration-200 ${
                      lastChangedSlot === 'cup'
                        ? 'border-[#111113] ring-2 ring-[#111113]/20'
                        : 'border-[#E6E6E8]'
                    }`}
                  >
                    <img
                      key={activeCupPhoto}
                      src={activeCupPhoto}
                      alt={
                        activeCupMod
                          ? lang === 'ar'
                            ? activeCupMod.nameAr
                            : activeCupMod.nameEn
                          : productName
                      }
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-opacity duration-200"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 pt-5 pb-2 text-white">
                      <div className="text-[10px] text-white/75 leading-none inline-flex items-center gap-1">
                        <span>{lang === 'ar' ? 'الكوب' : 'Cup'}</span>
                        <span aria-hidden="true">·</span>
                        <bdi dir="ltr" className="font-mono-num">
                          700
                        </bdi>
                        <span>{t(lang, 'ml')}</span>
                      </div>
                      <div className="text-xs font-bold truncate mt-0.5">
                        {activeCupMod
                          ? lang === 'ar'
                            ? activeCupMod.nameAr
                            : activeCupMod.nameEn
                          : lang === 'ar'
                          ? 'اختر الكوب'
                          : 'Pick Cup'}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`relative aspect-[4/3] rounded-xl overflow-hidden bg-white border transition-all duration-200 ${
                      lastChangedSlot === 'bowl'
                        ? 'border-[#111113] ring-2 ring-[#111113]/20'
                        : 'border-[#E6E6E8]'
                    }`}
                  >
                    <img
                      key={activeBowlPhoto}
                      src={activeBowlPhoto}
                      alt={
                        activeBowlMod
                          ? lang === 'ar'
                            ? activeBowlMod.nameAr
                            : activeBowlMod.nameEn
                          : productName
                      }
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-opacity duration-200"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 pt-5 pb-2 text-white">
                      <div className="text-[10px] text-white/75 leading-none inline-flex items-center gap-1">
                        <span>{lang === 'ar' ? 'الصحن' : 'Bowl'}</span>
                        <span aria-hidden="true">·</span>
                        <bdi dir="ltr" className="font-mono-num">
                          500
                        </bdi>
                        <span>{t(lang, 'ml')}</span>
                      </div>
                      <div className="text-xs font-bold truncate mt-0.5">
                        {activeBowlMod
                          ? lang === 'ar'
                            ? activeBowlMod.nameAr
                            : activeBowlMod.nameEn
                          : lang === 'ar'
                          ? 'اختر الصحن'
                          : 'Pick Bowl'}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 items-center justify-items-center py-1">
                  <img
                    src={photoSrc}
                    alt={productName}
                    referrerPolicy="no-referrer"
                    className="max-h-48 w-auto object-contain rounded-lg"
                  />
                  <img
                    src={OFFICIAL_SIGNATURE_EMPTY_PHOTO}
                    alt={lang === 'ar' ? 'شكل كوب السيقنتشر' : 'Signature cup & bowl container'}
                    referrerPolicy="no-referrer"
                    className="max-h-48 w-auto object-contain rounded-lg"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#5C5C62]">
                  {sigPreviewMode === 'combo'
                    ? lang === 'ar'
                      ? 'تتغيّر الصور تلقائياً حسب اختيارك للكوب والصحن'
                      : 'Photos update live as you pick your cup & bowl'
                    : lang === 'ar'
                    ? 'الشكل الرسمي لكوب قيشا (2 في 1)'
                    : 'Official 2-in-1 Signature Cup container'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSigPreviewMode((prev) => (prev === 'combo' ? 'official' : 'combo'))
                  }
                  className="px-2.5 py-1 text-[11px] font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {sigPreviewMode === 'combo'
                    ? lang === 'ar'
                      ? 'شكل الكوب الرسمي'
                      : 'Official Cup'
                    : lang === 'ar'
                    ? 'عرض اختياراتك'
                    : 'View Your Picks'}
                </button>
              </div>
            </div>
          ) : (
            <div className="relative">
              <ProductImage
                key={resolvedVariantPhoto}
                src={resolvedVariantPhoto}
                alt={productName}
                isPlaceholder={isPlaceholder && !resolvedVariantPhoto}
                lang={lang}
                className="aspect-[16/10] w-full"
              />
              {activeHeroBadge && (
                <div className="absolute bottom-3 start-3 px-3 py-1 rounded-lg bg-[#111113]/85 backdrop-blur-sm text-white text-xs font-semibold">
                  {activeHeroBadge}
                </div>
              )}
            </div>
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
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <bdi dir="ltr" className="font-mono-num">
                        {product.volumeApprox ? '~' : ''}
                        {product.volumeMl}
                      </bdi>
                      <span>{t(lang, 'ml')}</span>
                    </span>
                  </>
                )}
                {isSignature && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <span>{lang === 'ar' ? 'الكاسة' : 'Cup'}</span>
                      <bdi dir="ltr" className="font-mono-num">
                        700
                      </bdi>
                      <span>{t(lang, 'ml')}</span>
                      <span>/</span>
                      <span>{lang === 'ar' ? 'الصحن' : 'Bowl'}</span>
                      <bdi dir="ltr" className="font-mono-num">
                        500
                      </bdi>
                      <span>{t(lang, 'ml')}</span>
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
                    <bdi dir="ltr">{product.price}</bdi>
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
                    className={`text-xs flex items-center flex-wrap gap-1 ${
                      selectedSize === 'small' ? 'text-white/80' : 'text-[#5C5C62]'
                    }`}
                  >
                    <span className="font-semibold">{lang === 'ar' ? 'صغير' : 'Small'}</span>
                    <span className="opacity-85">({smallPortionLabel})</span>
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-center gap-1.5">
                    <bdi dir="ltr">{product.price}</bdi>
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
                    className={`text-xs flex items-center flex-wrap gap-1 ${
                      selectedSize === 'large' ? 'text-white/80' : 'text-[#5C5C62]'
                    }`}
                  >
                    <span className="font-semibold">{lang === 'ar' ? 'كبير' : 'Large'}</span>
                    <span className="opacity-85">({largePortionLabel})</span>
                  </div>
                  <div className="font-mono-num text-xl font-bold mt-1 inline-flex items-center gap-1.5">
                    <bdi dir="ltr">{product.largePrice}</bdi>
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
                  {lang === 'ar' ? 'مسببات الحساسية:' : 'Allergens:'}
                </span>{' '}
                <span>{lang === 'ar' ? allergen.ar : allergen.en}</span>
              </div>
            </div>
          )}

          {/* Cup Choices (e.g. Signature Cup 700 ml) */}
          {flavors.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113] inline-flex items-center gap-1">
                  {isSignature ? (
                    <>
                      <span>{lang === 'ar' ? 'اختر الكوب' : 'Choose Cup'}</span>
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
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => {
                        setSelectedCupId(mod.id);
                        setSigPreviewMode('combo');
                        setLastChangedSlot('cup');
                      }}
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
                            alt={lang === 'ar' ? mod.nameAr : mod.nameEn}
                            referrerPolicy="no-referrer"
                            className={`w-11 h-11 rounded-lg object-cover shrink-0 border ${
                              active ? 'border-white/30' : 'border-[#E6E6E8]'
                            }`}
                          />
                        )}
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

          {/* Bowl Choices (e.g. Signature Cup 500 ml) */}
          {options.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold text-[#111113] inline-flex items-center gap-1">
                  {isSignature ? (
                    <>
                      <span>{lang === 'ar' ? 'اختر الصحن' : 'Choose Bowl'}</span>
                      <span className="text-xs font-medium text-[#5C5C62]">
                        (<bdi dir="ltr">500</bdi> {t(lang, 'ml')})
                      </span>
                    </>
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
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => {
                        setSelectedBowlId(mod.id);
                        setSigPreviewMode('combo');
                        setLastChangedSlot('bowl');
                      }}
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
                            alt={lang === 'ar' ? mod.nameAr : mod.nameEn}
                            referrerPolicy="no-referrer"
                            className={`w-11 h-11 rounded-lg object-cover shrink-0 border ${
                              active ? 'border-white/30' : 'border-[#E6E6E8]'
                            }`}
                          />
                        )}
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
                  {lang === 'ar' ? 'إضافة علب صلصات (اختياري)' : 'Add Extra Sauce Cups (Optional)'}
                </h3>
                <span className="text-[11px] font-medium text-[#71717A] inline-flex items-center gap-1">
                  <bdi dir="ltr" className="font-mono-num">
                    +{defaultToppingPrice}
                  </bdi>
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
                          <bdi dir="ltr">+{topPrice}</bdi>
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
                <span className="inline-flex items-center gap-1.5">
                  <span>{lang === 'ar' ? 'إضافة للطلب' : 'Add to Order'}</span>
                  <span aria-hidden="true">·</span>
                  <bdi dir="ltr" className="font-mono-num">
                    {totalPrice}
                  </bdi>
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

import { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Language, MenuCategory, MenuModifier, MenuProduct } from '../types/menu';
import { t } from '../i18n/translations';
import { SAUCE_INGREDIENTS_META } from '../data/defaultMenu';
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
  const [selectedFlavorId, setSelectedFlavorId] = useState<string | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [selectedToppingIds, setSelectedToppingIds] = useState<string[]>([]);

  const linkedModifiers = useMemo(() => {
    if (!product) return [];
    return modifiers.filter(
      (m) => m.active && m.isApproved && m.productIds.includes(product.id)
    );
  }, [modifiers, product]);

  const flavors = linkedModifiers.filter((m) => m.type === 'flavor');
  const options = linkedModifiers.filter((m) => m.type === 'option');
  const toppings = linkedModifiers.filter((m) => m.type === 'topping');

  if (!product) return null;

  const productName = lang === 'ar' ? product.nameAr : product.nameEn;
  const secondaryName = lang === 'ar' ? product.nameEn : product.nameAr;
  const desc = lang === 'ar' ? product.descriptionAr : product.descriptionEn;
  const catName = category ? (lang === 'ar' ? category.nameAr : category.nameEn) : '';

  const toggleTopping = (id: string) => {
    setSelectedToppingIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const extrasTotal = (() => {
    let sum = 0;
    const chosenFlavor = flavors.find((f) => f.id === selectedFlavorId);
    if (chosenFlavor?.price) sum += chosenFlavor.price;
    const chosenOption = options.find((o) => o.id === selectedOptionId);
    if (chosenOption?.price) sum += chosenOption.price;
    for (const id of selectedToppingIds) {
      const top = toppings.find((item) => item.id === id);
      if (top) sum += top.price ?? defaultToppingPrice;
    }
    return sum;
  })();

  const totalPrice = product.price !== null ? product.price + extrasTotal : null;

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
        <div className="relative">
          <ProductImage
            src={product.imageUrl}
            alt={productName}
            isPlaceholder={product.isPlaceholderImage}
            lang={lang}
            className="aspect-[16/10] w-full"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t(lang, 'close')}
            className="absolute top-3 end-3 w-10 h-10 rounded-full bg-white/95 text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Header & Price */}
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-[#5C5C62] mb-1">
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
              <h2 className="text-2xl font-bold text-[#111113] leading-snug">
                {productName}
              </h2>
              {secondaryName && secondaryName.toLowerCase() !== productName.toLowerCase() && (
                <p className="text-sm text-[#5C5C62] font-display mt-0.5">{secondaryName}</p>
              )}
            </div>

            <div className="shrink-0 text-end">
              {product.price !== null ? (
                <div className="font-mono-num text-2xl font-bold text-[#111113]">
                  {product.price}{' '}
                  <span className="text-sm font-semibold text-[#5C5C62]">
                    {t(lang, 'sarCode')}
                  </span>
                </div>
              ) : (
                <div className="text-sm font-medium text-[#5C5C62]">
                  {t(lang, 'priceAtCounter')}
                </div>
              )}
            </div>
          </div>

          {desc && (
            <p className="text-sm text-[#3F3F46] leading-relaxed border-t border-[#F0F0F2] pt-4">
              {desc}
            </p>
          )}

          {/* Modifiers: Flavors */}
          {flavors.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <h3 className="text-sm font-semibold text-[#111113] mb-3">
                {t(lang, 'flavorsTitle')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {flavors.map((mod) => {
                  const active = selectedFlavorId === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedFlavorId(active ? null : mod.id)}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer ${
                        active
                          ? 'border-[#111113] bg-[#111113] text-white'
                          : 'border-[#E6E6E8] bg-white text-[#111113] hover:border-[#A1A1AA]'
                      }`}
                    >
                      <span className="truncate font-medium">
                        {lang === 'ar' ? mod.nameAr : mod.nameEn}
                      </span>
                      {mod.price !== null && mod.price > 0 && (
                        <span className="font-mono-num text-xs shrink-0">
                          +{mod.price} {t(lang, 'sarCode')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Modifiers: Options */}
          {options.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <h3 className="text-sm font-semibold text-[#111113] mb-3">
                {t(lang, 'optionsTitle')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {options.map((mod) => {
                  const active = selectedOptionId === mod.id;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setSelectedOptionId(active ? null : mod.id)}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer ${
                        active
                          ? 'border-[#111113] bg-[#111113] text-white'
                          : 'border-[#E6E6E8] bg-white text-[#111113] hover:border-[#A1A1AA]'
                      }`}
                    >
                      <span className="truncate font-medium">
                        {lang === 'ar' ? mod.nameAr : mod.nameEn}
                      </span>
                      {mod.price !== null && mod.price > 0 && (
                        <span className="font-mono-num text-xs shrink-0">
                          +{mod.price} {t(lang, 'sarCode')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Modifiers: Toppings & Extras */}
          {toppings.length > 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <h3 className="text-sm font-semibold text-[#111113] mb-3">
                {t(lang, 'toppingsTitle')}
              </h3>
              <div className="space-y-2">
                {toppings.map((mod) => {
                  const checked = selectedToppingIds.includes(mod.id);
                  const topPrice = mod.price ?? defaultToppingPrice;
                  const ingredients = SAUCE_INGREDIENTS_META[mod.id];
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => toggleTopping(mod.id)}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer text-start ${
                        checked
                          ? 'border-[#111113] bg-[#F4F4F5] text-[#111113]'
                          : 'border-[#E6E6E8] bg-white text-[#111113] hover:border-[#A1A1AA]'
                      }`}
                    >
                      <span className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-[#111113] border-[#111113] text-white'
                              : 'border-[#D4D4D8] bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {lang === 'ar' ? mod.nameAr : mod.nameEn}
                          </span>
                          {ingredients && (
                            <span className="block text-[11px] text-[#71717A] mt-0.5">
                              {lang === 'ar' ? ingredients.ar : ingredients.en}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="font-mono-num text-xs font-semibold text-[#111113] shrink-0">
                        +{topPrice} {t(lang, 'sarCode')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {product.supportsModifiers && linkedModifiers.length === 0 && (
            <div className="border-t border-[#F0F0F2] pt-4">
              <p className="text-xs text-[#5C5C62] leading-relaxed">
                {t(lang, 'noModifiersYet')}{' '}
                <span className="font-mono-num font-semibold text-[#111113]">
                  ({defaultToppingPrice} {t(lang, 'sarCode')})
                </span>
              </p>
            </div>
          )}
        </div>

        {/* Footer summary */}
        <div className="px-6 py-4 bg-[#FAFAFA] border-t border-[#E6E6E8] flex items-center justify-between gap-4">
          {totalPrice !== null ? (
            <div>
              <div className="text-xs text-[#5C5C62]">{t(lang, 'selectedTotal')}</div>
              <div className="font-mono-num text-lg font-bold text-[#111113]">
                {totalPrice} {t(lang, 'sarCode')}
              </div>
            </div>
          ) : (
            <div className="text-xs text-[#5C5C62]">{t(lang, 'priceAtCounter')}</div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-[#111113] text-white text-sm font-medium rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}

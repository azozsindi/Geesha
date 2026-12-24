import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, Printer, ShieldAlert, X } from 'lucide-react';
import type {
  Language,
  MenuCategory,
  MenuModifier,
  MenuProduct,
} from '../types/menu';
import {
  DEFAULT_PRODUCT_IMAGES,
  OFFICIAL_ALLERGEN_LIST,
} from '../catalog/defaultMenu';
import { BrandLogo } from './BrandLogo';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useEscapeKey } from '../lib/useEscapeKey';

interface PrintableMenuModalProps {
  open: boolean;
  lang: Language;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  onClose: () => void;
}

const PRODUCTION_MENU_URL = 'https://www.geeshabite.com/';

function stripSizeParens(label: string): string {
  return label.replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '').trim();
}

export function PrintableMenuModal({
  open,
  lang,
  categories,
  products,
  modifiers,
  defaultToppingPrice,
  onClose,
}: PrintableMenuModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  useEscapeKey(open, onClose);

  const qrTargetUrl = useMemo(() => {
    if (typeof window === 'undefined') return PRODUCTION_MENU_URL;
    const origin = window.location.origin;
    if (
      origin.includes('ais-dev-') ||
      origin.includes('geesha.vercel.app') ||
      origin.includes('localhost') ||
      origin.includes('127.0.0.1')
    ) {
      return PRODUCTION_MENU_URL;
    }
    return `${origin}/`;
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(qrTargetUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#111113', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, qrTargetUrl]);

  if (!open) return null;

  const visibleCats = [...categories]
    .filter((c) => c.visible)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const visibleProds = [...products]
    .filter((p) => p.visible && p.isApproved)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const activeSauces = [...modifiers]
    .filter((m) => m.active && m.isApproved && m.type === 'topping')
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const sigProduct = visibleProds.find((p) => p.categoryId === 'cat_signature');
  const sigPhoto =
    sigProduct?.imageUrl && !sigProduct.isPlaceholderImage
      ? sigProduct.imageUrl
      : DEFAULT_PRODUCT_IMAGES.prod_signature;

  const sigCups = modifiers
    .filter(
      (m) =>
        m.active &&
        m.isApproved &&
        m.type === 'flavor' &&
        (sigProduct ? m.productIds.includes(sigProduct.id) : true)
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const sigBowls = modifiers
    .filter(
      (m) =>
        m.active &&
        m.isApproved &&
        m.type === 'option' &&
        (sigProduct ? m.productIds.includes(sigProduct.id) : true)
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const drinksCat = visibleCats.find((c) => c.id === 'cat_drinks');
  const drinkProds = visibleProds.filter((p) => p.categoryId === 'cat_drinks');

  const snacksCat = visibleCats.find((c) => c.id === 'cat_snacks');
  const snackProds = visibleProds.filter((p) => p.categoryId === 'cat_snacks');

  const specialCat = visibleCats.find((c) => c.id === 'cat_special');
  const specialProds = visibleProds.filter((p) => p.categoryId === 'cat_special');

  const saucesCat = visibleCats.find((c) => c.id === 'cat_toppings');

  const customCats = visibleCats.filter(
    (c) =>
      !['cat_signature', 'cat_drinks', 'cat_snacks', 'cat_special', 'cat_toppings'].includes(c.id)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex flex-col items-center overflow-y-auto p-3 sm:p-6 print-sheet-wrapper"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'معاينة طباعة المنيو' : 'Printable Menu Preview'}
    >
      {/* Top Action Bar (Hidden when printing) */}
      <div
        className="w-full max-w-[210mm] mb-3 bg-[#111113] text-white rounded-xl px-4 py-3 flex items-center justify-between gap-3 sticky top-0 z-10 shadow-lg no-print"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">
            {lang === 'ar' ? 'نسخة طباعة المنيو (A4)' : 'Print-Ready Menu Sheet (A4)'}
          </div>
          <div className="text-[11px] text-white/75 truncate">
            {lang === 'ar'
              ? 'منسّقة للطباعة أو الحفظ بصيغة PDF على ورقة A4'
              : 'Formatted cleanly for A4 printing or Save as PDF'}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-white text-[#111113] hover:bg-[#F3F3F5] text-xs sm:text-sm font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>{lang === 'ar' ? 'طباعة الآن' : 'Print Now'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Actual Printable A4 Sheet */}
      <div
        className="w-full max-w-[210mm] bg-white text-[#111113] rounded-2xl print:rounded-none border border-[#E6E6E8] print:border-0 shadow-xl print:shadow-none p-6 sm:p-8 print:p-2 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Masthead */}
        <header className="flex items-center justify-between gap-4 pb-4 border-b-2 border-[#111113]">
          <div className="flex items-center gap-4 min-w-0">
            <BrandLogo lang={lang} heightClass="h-14" className="shrink-0" />
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-[#111113] leading-tight">
                {lang === 'ar' ? "قيشا بايتز | Geesha's Bite" : "Geesha's Bite | قيشا بايتز"}
              </h1>
              <p className="text-xs text-[#5C5C62] mt-1">
                {lang === 'ar'
                  ? 'قائمة الطعام الرسمية · تفضّل بالطلب مباشرة عند الكاشير'
                  : 'Official Food Truck Menu · Order directly at the cashier'}
              </p>
            </div>
          </div>

          {qrDataUrl && (
            <div className="flex flex-col items-center shrink-0">
              <img
                src={qrDataUrl}
                alt="Menu QR Code"
                className="w-16 h-16 border border-[#E6E6E8] rounded-md p-0.5 bg-white"
              />
              <span className="text-[9px] font-semibold text-[#5C5C62] mt-1">
                {lang === 'ar' ? 'امسح للمنيو الرقمي' : 'Scan Digital Menu'}
              </span>
            </div>
          )}
        </header>

        {/* Featured Signature Cup Strip */}
        {sigProduct && (
          <section className="border-2 border-[#111113] rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4 break-inside-avoid">
            <div className="w-24 h-28 bg-[#FAFAFA] rounded-lg flex items-center justify-center p-1.5 shrink-0 border border-[#ECECEE]">
              <img
                src={sigPhoto}
                alt={lang === 'ar' ? sigProduct.nameAr : sigProduct.nameEn}
                referrerPolicy="no-referrer"
                className="max-h-full w-auto object-contain"
              />
            </div>
            <div className="flex-1 min-w-0 w-full space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-[#111113]">
                    {lang === 'ar' ? 'كوب قيشا' : 'SIGNATURE'}{' '}
                    <span className="text-xs font-display font-medium text-[#71717A] ms-1">
                      {lang === 'ar' ? 'SIGNATURE' : 'كوب قيشا'}
                    </span>
                  </h2>
                  <p className="text-xs font-semibold text-[#5C5C62] tabular-nums">
                    {lang === 'ar'
                      ? 'الكاسة 700 مل  ·  الصحن 500 مل'
                      : 'Cup 700 ml  ·  Bowl 500 ml'}
                  </p>
                </div>
                {sigProduct.price !== null && (
                  <div className="px-3 py-1 bg-[#111113] text-white rounded-lg font-mono-num text-base font-bold shrink-0 inline-flex items-center gap-1">
                    <span>{sigProduct.price}</span>
                    <SaudiRiyalSymbol className="h-[0.85em] w-auto" />
                  </div>
                )}
              </div>

              <div className="pt-1.5 border-t border-[#F0F0F2] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-[#3F3F46]">
                <div>
                  <span className="font-bold text-[#111113]">
                    {lang === 'ar' ? 'الكوب: ' : 'Cup: '}
                  </span>
                  {sigCups.length > 0
                    ? sigCups.map((c) => (lang === 'ar' ? c.nameAr : c.nameEn)).join(' / ')
                    : lang === 'ar'
                    ? 'كركدية / موهيتو انريجي / آيس تي'
                    : 'Hibiscus / Energy Mojito / Iced Tea'}
                </div>
                <div>
                  <span className="font-bold text-[#111113]">
                    {lang === 'ar' ? 'الصحن: ' : 'Bowl: '}
                  </span>
                  {sigBowls.length > 0
                    ? sigBowls.map((b) => (lang === 'ar' ? b.nameAr : b.nameEn)).join(' / ')
                    : lang === 'ar'
                    ? 'بان كيك / لحوح / بطاطس'
                    : 'Pancake / Lahoh / Fries'}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Main 2-Column Editorial Print Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
          {/* Column 1: Beverages + Notice + Cheesecake */}
          <div className="space-y-5">
            {drinksCat && drinkProds.length > 0 && (
              <section className="space-y-2.5 break-inside-avoid">
                <div className="flex items-baseline justify-between pb-1.5 border-b border-[#111113]">
                  <h2 className="text-base font-bold text-[#111113]">
                    {lang === 'ar' ? drinksCat.nameAr : drinksCat.nameEn}
                    <span className="text-[11px] font-display font-medium text-[#71717A] ms-1.5">
                      {lang === 'ar' ? drinksCat.nameEn : drinksCat.nameAr}
                    </span>
                  </h2>
                  <span className="font-mono-num text-xs font-semibold text-[#5C5C62]">
                    500 {lang === 'ar' ? 'مل' : 'ml'}
                  </span>
                </div>

                <div className="divide-y divide-[#F0F0F2]">
                  {drinkProds.map((item, idx) => {
                    const drinkFlavors = modifiers
                      .filter(
                        (m) =>
                          m.active &&
                          m.isApproved &&
                          m.type === 'flavor' &&
                          m.productIds.includes(item.id)
                      )
                      .sort((a, b) => a.sortOrder - b.sortOrder);
                    return (
                      <div
                        key={item.id}
                        className="py-2 flex items-baseline justify-between gap-2 text-sm"
                      >
                        <div className="min-w-0">
                          <div>
                            <span className="font-mono-num text-xs text-[#71717A] me-1.5">
                              {idx + 1}.
                            </span>
                            <span className="font-bold text-[#111113]">
                              {lang === 'ar' ? item.nameAr : item.nameEn}
                            </span>
                            <span className="text-[11px] font-display text-[#71717A] ms-1.5">
                              {lang === 'ar' ? item.nameEn : item.nameAr}
                            </span>
                          </div>
                          {drinkFlavors.length > 0 && (
                            <div className="text-[11px] text-[#5C5C62] mt-0.5 ps-4">
                              {lang === 'ar' ? 'النكهات: ' : 'Flavors: '}
                              {drinkFlavors
                                .map((f) => (lang === 'ar' ? f.nameAr : f.nameEn))
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                        <span className="font-mono-num font-bold text-[#111113] shrink-0 inline-flex items-center gap-1">
                          <span>{item.price}</span>
                          <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Official Caffeine Notice */}
                <div className="border border-[#111113] rounded-lg p-2.5 bg-[#FAFAFA] flex items-start gap-2 text-[11px] leading-relaxed">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-[#111113]">
                      {lang === 'ar' ? 'تنبيه | IMPORTANT NOTICE' : 'IMPORTANT NOTICE | تنبيه'}
                    </div>
                    <p className="text-[#3F3F46] mt-0.5">
                      {lang === 'ar'
                        ? 'بعض مشروباتنا تحتوي على الكافيين ومشروبات الطاقة (Energy Drinks). يرجى الانتباه عند الطلب، خاصّةً للأطفال والحوامل والأشخاص الحساسين للكافيين أو الذين يُنصحون بتجنب المنبهات.'
                        : 'Some beverages contain caffeine and Energy Drinks. Please be mindful when ordering, especially for children, pregnant women, and caffeine-sensitive individuals.'}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {specialCat && specialProds.length > 0 && (
              <section className="space-y-2 break-inside-avoid">
                <div className="flex items-baseline justify-between pb-1.5 border-b border-[#111113]">
                  <h2 className="text-base font-bold text-[#111113]">
                    {lang === 'ar' ? specialCat.nameAr : specialCat.nameEn}
                  </h2>
                  <span className="font-mono-num text-xs font-semibold text-[#5C5C62]">
                    350 {lang === 'ar' ? 'مل' : 'ml'}
                  </span>
                </div>
                <div className="divide-y divide-[#F0F0F2]">
                  {specialProds.map((item) => (
                    <div
                      key={item.id}
                      className="py-2 flex items-baseline justify-between gap-2 text-sm"
                    >
                      <div>
                        <span className="font-bold text-[#111113]">
                          {lang === 'ar' ? item.nameAr : item.nameEn}
                        </span>
                        <span className="text-[11px] font-display text-[#71717A] ms-1.5">
                          {lang === 'ar' ? item.nameEn : item.nameAr}
                        </span>
                      </div>
                      <span className="font-mono-num font-bold text-[#111113] shrink-0 inline-flex items-center gap-1">
                        <span>{item.price}</span>
                        <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Any custom categories added via Admin */}
            {customCats.map((cat) => {
              const items = visibleProds.filter((p) => p.categoryId === cat.id);
              if (items.length === 0) return null;
              return (
                <section key={cat.id} className="space-y-2 break-inside-avoid">
                  <div className="pb-1.5 border-b border-[#111113]">
                    <h2 className="text-base font-bold text-[#111113]">
                      {lang === 'ar' ? cat.nameAr : cat.nameEn}
                    </h2>
                  </div>
                  <div className="divide-y divide-[#F0F0F2]">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="py-1.5 flex items-baseline justify-between gap-2 text-sm"
                      >
                        <span className="font-bold text-[#111113]">
                          {lang === 'ar' ? item.nameAr : item.nameEn}
                        </span>
                        {item.price !== null && (
                          <span className="font-mono-num font-bold text-[#111113] shrink-0 inline-flex items-center gap-1">
                            <span>
                              {item.largePrice
                                ? `${item.price} / ${item.largePrice}`
                                : item.price}
                            </span>
                            <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>

          {/* Column 2: Baked Goods & Savories (Small/Large Table) + 10 Sauce Cups */}
          <div className="space-y-5">
            {snacksCat && snackProds.length > 0 && (
              <section className="space-y-2 break-inside-avoid">
                <div className="flex items-baseline justify-between pb-1.5 border-b border-[#111113]">
                  <h2 className="text-base font-bold text-[#111113]">
                    {lang === 'ar' ? snacksCat.nameAr : snacksCat.nameEn}
                    <span className="text-[11px] font-display font-medium text-[#71717A] ms-1.5">
                      {lang === 'ar' ? snacksCat.nameEn : snacksCat.nameAr}
                    </span>
                  </h2>
                  <span className="font-mono-num text-[11px] font-semibold text-[#5C5C62]">
                    20 oz / 26 oz
                  </span>
                </div>

                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E6E6E8] text-[11px] text-[#5C5C62]">
                      <th className="py-1.5 text-start font-semibold">
                        {lang === 'ar' ? 'الصنف' : 'Item'}
                      </th>
                      <th className="py-1.5 text-center font-semibold whitespace-nowrap">
                        {lang === 'ar' ? 'صغير (20 oz)' : 'Small (20 oz)'}
                      </th>
                      <th className="py-1.5 text-end font-semibold whitespace-nowrap">
                        {lang === 'ar' ? 'كبير (26 oz)' : 'Large (26 oz)'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F0F2]">
                    {snackProds.map((item, idx) => {
                      const isDual =
                        item.largePrice !== null && item.largePrice !== undefined;
                      return (
                        <tr key={item.id}>
                          <td className="py-2 font-bold text-[#111113]">
                            <span className="font-mono-num text-xs text-[#71717A] me-1.5">
                              {idx + 1}.
                            </span>
                            {lang === 'ar' ? item.nameAr : item.nameEn}
                            {!isDual && item.volumeMl !== null && (
                              <span className="font-mono-num text-[11px] font-medium text-[#71717A] ms-1.5">
                                ({item.volumeMl} {lang === 'ar' ? 'مل' : 'ml'})
                              </span>
                            )}
                          </td>
                          {isDual ? (
                            <>
                              <td className="py-2 text-center font-mono-num font-bold text-[#111113] whitespace-nowrap">
                                {item.price !== null ? (
                                  <span className="inline-flex items-center gap-1">
                                    <span>{item.price}</span>
                                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="py-2 text-end font-mono-num font-bold text-[#111113] whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <span>{item.largePrice}</span>
                                  <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                                </span>
                              </td>
                            </>
                          ) : (
                            <td
                              colSpan={2}
                              className="py-2 text-end font-mono-num font-bold text-[#111113] whitespace-nowrap"
                            >
                              {item.price !== null ? (
                                <span className="inline-flex items-center gap-1">
                                  <span>{item.price}</span>
                                  <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            )}

            {saucesCat && activeSauces.length > 0 && (
              <section className="space-y-2.5 break-inside-avoid">
                <div className="flex items-baseline justify-between pb-1.5 border-b border-[#111113]">
                  <h2 className="text-base font-bold text-[#111113]">
                    {lang === 'ar' ? saucesCat.nameAr : saucesCat.nameEn}
                    <span className="text-[11px] font-display font-medium text-[#71717A] ms-1.5">
                      {lang === 'ar' ? saucesCat.nameEn : saucesCat.nameAr}
                    </span>
                  </h2>
                  <span className="font-mono-num text-xs font-bold text-[#111113] inline-flex items-center gap-1">
                    <span>
                      60 {lang === 'ar' ? 'مل' : 'ml'} · {defaultToppingPrice}
                    </span>
                    <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {activeSauces.map((sauce, idx) => (
                    <div
                      key={sauce.id}
                      className="flex items-baseline justify-between gap-1 py-1 border-b border-[#F4F4F6]"
                    >
                      <span className="font-medium text-[#111113] truncate">
                        <span className="font-mono-num text-[10px] text-[#71717A] me-1">
                          {idx + 1}.
                        </span>
                        {stripSizeParens(lang === 'ar' ? sauce.nameAr : sauce.nameEn)}
                      </span>
                      <span className="font-mono-num text-[11px] font-semibold text-[#5C5C62] shrink-0 inline-flex items-center gap-0.5">
                        <span>{sauce.price ?? defaultToppingPrice}</span>
                        <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        {/* Official Allergen Information Footer Block */}
        <footer className="pt-3.5 border-t-2 border-[#111113] space-y-2 break-inside-avoid">
          <div className="flex items-center gap-2 text-xs font-bold text-[#111113]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'ar'
                ? 'مسببات الحساسية | ALLERGEN INFORMATION'
                : 'ALLERGEN INFORMATION | مسببات الحساسية'}
            </span>
          </div>
          <p className="text-[11px] text-[#3F3F46] leading-relaxed">
            {lang === 'ar'
              ? 'يرجى العلم أن منتجاتنا قد تحتوي على أو تكون محضّرة باستخدام المكونات التالية: '
              : 'Please note our products may contain or be prepared with: '}
            <strong className="text-[#111113]">
              {OFFICIAL_ALLERGEN_LIST.map((a) =>
                lang === 'ar' ? `${a.ar} (${a.en})` : `${a.en} (${a.ar})`
              ).join(' · ')}
            </strong>
            .
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C5C62]">
            <span>
              {lang === 'ar'
                ? 'قد تحتوي بعض المنتجات على آثار من مسببات الحساسية نتيجة التحضير في بيئة مشتركة. يرجى إبلاغنا مسبقاً قبل الطلب.'
                : 'Items may contain traces of allergens from shared prep areas. Please inform us before ordering.'}
            </span>
            <span className="font-bold text-[#111113]" dir="ltr">
              Your safety matters to us!
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}

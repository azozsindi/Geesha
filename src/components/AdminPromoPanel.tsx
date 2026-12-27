import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Percent,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type Language,
  type MenuCategory,
  type MenuProduct,
  type PromoBoardConfig,
  type PromoCtaTargetType,
  type PromoSlide,
  type PromoTheme,
  type PromoTickerSpeed,
} from '../types/menu';
import { buildDefaultPromoBoard } from '../catalog/defaultMenu';
import { compressImageFile } from '../lib/imageUtils';
import { updatePromoBoardSettings } from '../lib/menuService';
import {
  DEFAULT_KEPT_SIGNATURE_PRICE,
  DEFAULT_LAUNCH_DISCOUNT_PERCENT,
  KEPT_CAMPAIGN_TAGLINE,
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_PRODUCT_ID,
  clampDiscountPercent,
  formatSar,
  resolveItemPricing,
} from '../lib/pricing';
import { PromoShowcaseBoard } from './PromoShowcaseBoard';
import { PromoTickerBar } from './PromoTickerBar';

interface AdminPromoPanelProps {
  lang: Language;
  promoBoard?: PromoBoardConfig | null;
  categories: MenuCategory[];
  products: MenuProduct[];
  defaultToppingPrice?: number;
  onSaved?: (saved: PromoBoardConfig) => void;
}

const THEME_OPTIONS: {
  id: PromoTheme;
  labelAr: string;
  labelEn: string;
  swatchClass: string;
}[] = [
  {
    id: 'obsidian',
    labelAr: 'فحمي فاخر',
    labelEn: 'Obsidian',
    swatchClass: 'bg-[#111113] border-[#27272A]',
  },
  {
    id: 'ivory',
    labelAr: 'أبيض تحريري',
    labelEn: 'Editorial Light',
    swatchClass: 'bg-white border-[#D4D4D8]',
  },
  {
    id: 'emerald',
    labelAr: 'أخضر ملكي',
    labelEn: 'Deep Forest',
    swatchClass: 'bg-[#0F2A22] border-[#1E4438]',
  },
  {
    id: 'amber',
    labelAr: 'قهوة وذهبي',
    labelEn: 'Espresso Gold',
    swatchClass: 'bg-[#231914] border-[#3B2B22]',
  },
];

function createPromoId(): string {
  return `promo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildPresetSlide(
  kind: 'opening' | 'discount' | 'new_item',
  products: MenuProduct[]
): PromoSlide {
  const sigImg = products.find((p) => p.id === 'prod_signature')?.imageUrl || '';
  if (kind === 'opening') {
    return {
      id: createPromoId(),
      active: true,
      eyebrowAr: 'بمناسبة الافتتاح',
      eyebrowEn: 'Grand Opening',
      titleAr: 'عروض الافتتاح المميزة في قيشا بايتز',
      titleEn: "Grand Opening Specials at Geesha's Bite",
      subtitleAr:
        'حياكم الله بمناسبة الافتتاح! اطلب قيشا سيجنتشر المزدوج واستمتع بتجربة طازجة ومميزة من عربة قيشا.',
      subtitleEn:
        "Celebrate our grand opening with our 2-in-1 GEESHA'S SIGNATURE freshly prepared at the truck.",
      highlightAr: 'عرض الافتتاح',
      highlightEn: 'OPENING SPECIAL',
      validUntilAr: 'لفترة محدودة بمناسبة الافتتاح',
      validUntilEn: 'Limited time opening offer',
      ctaLabelAr: 'اطلب قيشا سيجنتشر',
      ctaLabelEn: "Order GEESHA'S SIGNATURE",
      ctaTargetType: 'product',
      ctaTargetId: 'prod_signature',
      imageUrl: sigImg,
      theme: 'obsidian',
    };
  }
  if (kind === 'discount') {
    return {
      id: createPromoId(),
      active: true,
      eyebrowAr: 'عرض الافتتاح | OPENING SPECIAL',
      eyebrowEn: 'عرض الافتتاح | OPENING SPECIAL',
      titleAr: 'عرض الافتتاح | OPENING SPECIAL — خصم 20% على كامل المنيو',
      titleEn: 'عرض الافتتاح | OPENING SPECIAL — 20% OFF Entire Menu',
      subtitleAr: 'استفد من عرض الافتتاح عند الطلب عبر المنيو الإلكتروني والاستلام من الشباك.',
      subtitleEn: 'Enjoy our opening special when ordering directly from our digital menu.',
      highlightAr: 'خصم 20%',
      highlightEn: '20% OFF',
      validUntilAr: 'العرض سارٍ لفترة محدودة',
      validUntilEn: 'Limited-time offer',
      ctaLabelAr: 'تصفّح لقمتنا',
      ctaLabelEn: 'Browse Bites',
      ctaTargetType: 'category',
      ctaTargetId: 'cat_snacks',
      imageUrl: '',
      theme: 'amber',
    };
  }
  return {
    id: createPromoId(),
    active: true,
    eyebrowAr: 'وصل حديثاً',
    eyebrowEn: 'New Arrival',
    titleAr: 'جرّب الإضافة الجديدة في منيو قيشا بايتز',
    titleEn: "Try What's New on the Geesha's Bite Menu",
    subtitleAr: 'محضّر طازجاً يومياً بكميات محدودة — متوفر الآن للطلب المباشر.',
    subtitleEn: 'Freshly made daily in limited batches — available for pickup now.',
    highlightAr: 'جديد اليوم',
    highlightEn: 'Fresh Drop',
    validUntilAr: 'متوفر اليوم حتى نفاد الكمية',
    validUntilEn: 'Available today while supplies last',
    ctaLabelAr: 'استعرض الأصناف',
    ctaLabelEn: 'Explore Menu',
    ctaTargetType: 'category',
    ctaTargetId: 'cat_drinks',
    imageUrl: '',
    theme: 'emerald',
  };
}

export function AdminPromoPanel({
  lang,
  promoBoard,
  categories,
  products,
  defaultToppingPrice = 3,
  onSaved,
}: AdminPromoPanelProps) {
  const initialBoard = useMemo<PromoBoardConfig>(
    () => (promoBoard ? structuredClone(promoBoard) : buildDefaultPromoBoard()),
    [promoBoard]
  );

  const [draft, setDraft] = useState<PromoBoardConfig>(initialBoard);
  const [selectedSlideId, setSelectedSlideId] = useState<string>(
    () => initialBoard.slides[0]?.id ?? ''
  );
  const [previewLang, setPreviewLang] = useState<Language>(lang);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync with server when not editing unsaved local changes
  useEffect(() => {
    if (!dirty && promoBoard) {
      setDraft(structuredClone(promoBoard));
      if (
        promoBoard.slides.length > 0 &&
        !promoBoard.slides.some((s) => s.id === selectedSlideId)
      ) {
        setSelectedSlideId(promoBoard.slides[0].id);
      }
    }
  }, [dirty, promoBoard, selectedSlideId]);

  useEffect(() => {
    setPreviewLang(lang);
  }, [lang]);

  const activeSlidesCount = useMemo(
    () =>
      draft.slides.filter((s) => s.active && Boolean(s.titleAr.trim() || s.titleEn.trim())).length,
    [draft.slides]
  );

  const selectedSlide = useMemo(
    () => draft.slides.find((s) => s.id === selectedSlideId) ?? draft.slides[0] ?? null,
    [draft.slides, selectedSlideId]
  );

  const productPhotoChoices = useMemo(
    () =>
      products
        .filter((p) => p.imageUrl && !p.isPlaceholderImage)
        .slice(0, 8),
    [products]
  );

  const showTempNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
  };

  // Persist campaign toggle / percentage updates immediately so live menu reflects changes right away
  const persistPromoUpdate = async (
    nextBoard: PromoBoardConfig,
    successAr: string,
    successEn: string
  ) => {
    const prevSnapshot = draft;
    setDraft(nextBoard);
    setToggling(true);
    setNotice(null);
    try {
      const saved = await updatePromoBoardSettings(nextBoard);
      setDraft(structuredClone(saved));
      setDirty(false);
      onSaved?.(saved);
      showTempNotice('success', lang === 'ar' ? successAr : successEn);
    } catch (err) {
      setDraft(prevSnapshot);
      showTempNotice(
        'error',
        err instanceof Error
          ? err.message
          : lang === 'ar'
          ? 'تعذّر حفظ التعديل. حاول مرة أخرى.'
          : 'Could not save change. Please try again.'
      );
    } finally {
      setToggling(false);
    }
  };

  const handleToggleLaunchDiscount = async () => {
    const nextEnabled = !(draft.launchDiscountEnabled === true && draft.keptPriceModeEnabled !== true);
    const pct = clampDiscountPercent(draft.launchDiscountPercent ?? DEFAULT_LAUNCH_DISCOUNT_PERCENT);
    const nextBoard: PromoBoardConfig = {
      ...draft,
      launchDiscountEnabled: nextEnabled,
      launchDiscountPercent: pct,
      keptPriceModeEnabled: nextEnabled ? false : draft.keptPriceModeEnabled,
    };
    await persistPromoUpdate(
      nextBoard,
      nextEnabled
        ? `تم تفعيل خصم الافتتاح (${pct}%) فعلياً على كامل المنيو والسلة والطلبات.`
        : 'تم إيقاف خصم الافتتاح وعادت جميع الأسعار إلى أصلها فوراً.',
      nextEnabled
        ? `Grand Opening ${pct}% discount is now LIVE across the menu, cart, and orders.`
        : 'Launch discount turned off — all menu prices restored to their base prices immediately.'
    );
  };

  const handleSaveLaunchPercent = async () => {
    const pct = clampDiscountPercent(draft.launchDiscountPercent ?? DEFAULT_LAUNCH_DISCOUNT_PERCENT);
    const nextBoard: PromoBoardConfig = {
      ...draft,
      launchDiscountPercent: pct,
    };
    await persistPromoUpdate(
      nextBoard,
      `تم تحديث نسبة خصم الافتتاح إلى ${pct}% بنجاح.`,
      `Launch discount percentage updated to ${pct}%.`
    );
  };

  const handleToggleKeptMode = async () => {
    const nextKept = draft.keptPriceModeEnabled !== true;
    const keptPrice = draft.keptSignaturePrice ?? DEFAULT_KEPT_SIGNATURE_PRICE;
    const nextBoard: PromoBoardConfig = {
      ...draft,
      keptPriceModeEnabled: nextKept,
      keptSignaturePrice: keptPrice,
      // Turning on permanent "ثبّتناه" automatically disables temporary launch discount to prevent double-discounting
      launchDiscountEnabled: nextKept ? false : draft.launchDiscountEnabled,
    };
    await persistPromoUpdate(
      nextBoard,
      nextKept
        ? `تم تفعيل وضع «ثبّتناه» — قيشا سيجنتشر الآن ${formatSar(keptPrice)} ر.س بسعر دائم مع الشريط العلوي.`
        : 'تم إيقاف وضع «ثبّتناه».',
      nextKept
        ? `"We Kept It" mode is now ON — GEESHA'S SIGNATURE is permanently ${formatSar(keptPrice)} SAR with the top banner.`
        : '"We Kept It" mode turned OFF.'
    );
  };

  const isTickerVisibleLive = draft.tickerEnabled !== false;

  // Single unified ON / OFF toggle for the top moving ticker bar (keeps enabled & tickerEnabled in sync)
  const handleToggleMasterEnabled = async () => {
    const nextVisible = !isTickerVisibleLive;
    const nextBoard: PromoBoardConfig = {
      ...draft,
      enabled: nextVisible,
      tickerEnabled: nextVisible,
    };
    await persistPromoUpdate(
      nextBoard,
      nextVisible
        ? 'تم إظهار الشريط المتحرك أعلى منيو العملاء.'
        : 'تم إخفاء الشريط المتحرك عن منيو العملاء (تبقى الأسعار والخصومات الفعالة كما هي).',
      nextVisible
        ? 'Top moving ticker bar is now visible on the customer menu.'
        : 'Top moving ticker bar hidden from customers (active menu discounts remain intact).'
    );
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const saved = await updatePromoBoardSettings(draft);
      setDraft(structuredClone(saved));
      setDirty(false);
      onSaved?.(saved);
      showTempNotice(
        'success',
        saved.enabled
          ? lang === 'ar'
            ? 'تم حفظ تعديلات لوحة الإعلانات وتحديثها مباشرة للعملاء.'
            : 'Promotional board changes saved and live for customers.'
          : lang === 'ar'
          ? 'تم حفظ الإعلانات بنجاح (اللوحة مقفلة حالياً — فعّلها عند الرغبة بالعرض).'
          : 'Promotions saved (board is currently off — toggle it on when ready).'
      );
    } catch (err) {
      showTempNotice(
        'error',
        err instanceof Error
          ? err.message
          : lang === 'ar'
          ? 'تعذّر حفظ الإعلانات. حاول مرة أخرى.'
          : 'Failed to save promotions. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const updateSelectedSlide = (patch: Partial<PromoSlide>) => {
    if (!selectedSlide) return;
    setDraft((prev) => ({
      ...prev,
      slides: prev.slides.map((s) => (s.id === selectedSlide.id ? { ...s, ...patch } : s)),
    }));
    setDirty(true);
  };

  const handleAddPreset = (kind: 'opening' | 'discount' | 'new_item') => {
    if (draft.slides.length >= 6) {
      showTempNotice(
        'error',
        lang === 'ar'
          ? 'الحد الأقصى 6 إعلانات للحفاظ على سرعة وأناقة المنيو.'
          : 'Maximum of 6 slides to keep the menu fast and uncluttered.'
      );
      return;
    }
    const created = buildPresetSlide(kind, products);
    setDraft((prev) => ({ ...prev, slides: [...prev.slides, created] }));
    setSelectedSlideId(created.id);
    setDirty(true);
    setNotice(null);
  };

  const handleDeleteSlide = (slideId: string) => {
    setDraft((prev) => {
      const remaining = prev.slides.filter((s) => s.id !== slideId);
      if (selectedSlideId === slideId) {
        setSelectedSlideId(remaining[0]?.id ?? '');
      }
      return { ...prev, slides: remaining };
    });
    setDirty(true);
  };

  const handleToggleSlideActive = (slideId: string) => {
    setDraft((prev) => ({
      ...prev,
      slides: prev.slides.map((s) => (s.id === slideId ? { ...s, active: !s.active } : s)),
    }));
    setDirty(true);
  };

  const handleMoveSlide = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.slides.length) return;
    setDraft((prev) => {
      const copy = [...prev.slides];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return { ...prev, slides: copy };
    });
    setDirty(true);
  };

  const handleUploadImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedSlide) return;
    setUploadingImage(true);
    setNotice(null);
    try {
      const compressed = await compressImageFile(file);
      updateSelectedSlide({ imageUrl: compressed });
    } catch {
      showTempNotice(
        'error',
        lang === 'ar' ? 'تعذّر معالجة الصورة المختارة.' : 'Could not process selected image.'
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const launchPctValue = clampDiscountPercent(
    draft.launchDiscountPercent ?? DEFAULT_LAUNCH_DISCOUNT_PERCENT
  );
  const keptModeOn = draft.keptPriceModeEnabled === true;
  const launchDiscountOn = draft.launchDiscountEnabled === true && !keptModeOn;
  const sigProduct = products.find((p) => p.id === SIGNATURE_PRODUCT_ID);
  const sampleDrink = products.find((p) => p.id === 'prod_drink_hibiscus') ?? products.find((p) => p.categoryId === 'cat_drinks');
  const sigPreviewPrice = resolveItemPricing(sigProduct?.price ?? 30, draft, {
    isSignatureCup: true,
  });
  const drinkPreviewPrice = resolveItemPricing(sampleDrink?.price ?? 14, draft);
  const saucePreviewPrice = resolveItemPricing(defaultToppingPrice, draft);

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-white border-[#111113] text-[#111113]'
              : 'bg-[#111113] border-[#111113] text-white'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label={lang === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notice'}
            title={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="cursor-pointer opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* GRAND OPENING LAUNCH DISCOUNT CONTROL CARD */}
      <div className="bg-white border-2 border-[#111113] rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center flex-wrap gap-2">
              <Percent className="w-5 h-5 text-[#111113] shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                {lang === 'ar'
                  ? 'خطة الافتتاح — خصم فعلي على كامل المنيو (عرض الافتتاح | OPENING SPECIAL)'
                  : 'Opening Plan — Real Menu-Wide Discount (عرض الافتتاح | OPENING SPECIAL)'}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                  launchDiscountOn
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#F4F4F5] text-[#52525B]'
                }`}
              >
                {launchDiscountOn
                  ? lang === 'ar'
                    ? `مفعّل الآن (-${launchPctValue}%)`
                    : `ACTIVE (-${launchPctValue}%)`
                  : lang === 'ar'
                  ? 'متوقف'
                  : 'OFF'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#5C5C62] leading-relaxed">
              {lang === 'ar'
                ? 'يُطبّق الخصم فعلياً على جميع أصناف المنيو (قيشا سيجنتشر، المشروبات، لقمتنا، والإضافات/الصلصات) في العرض والسلة وإجمالي الطلب والأدمن. إيقافه يعيد كل الأسعار لأصلها فوراً دون تعديل أسعار المنتجات المحفوظة.'
                : 'Applies a real discount to every product and sauce across the menu, cart, submitted orders, and Admin. Turning it off immediately restores all original base prices without touching product records.'}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={launchDiscountOn}
            disabled={toggling || saving}
            onClick={() => void handleToggleLaunchDiscount()}
            className={`inline-flex items-center gap-3 px-4 py-2.5 rounded-lg border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
              launchDiscountOn
                ? 'bg-[#111113] text-white border-[#111113] hover:bg-[#27272A]'
                : 'bg-[#FAFAFA] text-[#111113] border-[#D4D4D8] hover:border-[#111113]'
            }`}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                launchDiscountOn ? 'bg-emerald-500' : 'bg-[#D4D4D8]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                  launchDiscountOn
                    ? lang === 'ar'
                      ? '-translate-x-4.5'
                      : 'translate-x-4.5'
                    : lang === 'ar'
                    ? '-translate-x-1'
                    : 'translate-x-1'
                }`}
              />
            </span>
            <span>
              {toggling
                ? '...'
                : launchDiscountOn
                ? lang === 'ar'
                  ? 'خصم الافتتاح مفعّل — اضغط للإيقاف'
                  : 'Launch Discount ON — Turn Off'
                : lang === 'ar'
                ? 'تفعيل خصم الافتتاح'
                : 'Enable Launch Discount'}
            </span>
          </button>
        </div>

        <div className="pt-4 border-t border-[#F0F0F2] grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5 flex items-end gap-2.5">
            <div className="flex-1 space-y-1.5">
              <label className="text-xs font-bold text-[#111113]">
                {lang === 'ar' ? 'نسبة خصم الافتتاح (%)' : 'Launch Discount Percentage (%)'}
              </label>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={90}
                  step={1}
                  dir="ltr"
                  value={draft.launchDiscountPercent ?? DEFAULT_LAUNCH_DISCOUNT_PERCENT}
                  onChange={(e) => {
                    const v = clampDiscountPercent(e.target.value);
                    setDraft((prev) => ({ ...prev, launchDiscountPercent: v }));
                    setDirty(true);
                  }}
                  className="w-full px-3.5 py-2 text-sm font-mono-num font-bold bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                />
                <span className="absolute top-1/2 -translate-y-1/2 end-3 text-xs font-bold text-[#71717A]">
                  %
                </span>
              </div>
            </div>
            <button
              type="button"
              disabled={toggling || saving}
              onClick={() => void handleSaveLaunchPercent()}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] hover:bg-[#27272A] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap h-[38px]"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'حفظ النسبة' : 'Apply %'}</span>
            </button>
          </div>

          <div className="lg:col-span-7 bg-[#FAFAFA] border border-[#E6E6E8] rounded-xl p-3.5 space-y-2 text-xs">
            <div className="font-bold text-[#111113]">
              {lang === 'ar'
                ? 'معاينة الأسعار الحية (قبل ← بعد) + الولاء:'
                : 'Live Price Preview (Before → After) & Loyalty:'}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[#3F3F46]">
              <span>
                <strong>{lang === 'ar' ? 'قيشا سيجنتشر:' : "GEESHA'S SIGNATURE:"}</strong>{' '}
                {sigPreviewPrice.isDiscounted ? (
                  <>
                    <bdi dir="ltr" className="font-mono-num font-bold line-through text-red-600 decoration-red-600 decoration-2">
                      {formatSar(sigPreviewPrice.originalPrice)}
                    </bdi>{' '}
                    ←{' '}
                    <bdi dir="ltr" className="font-mono-num font-bold text-emerald-700">
                      {formatSar(sigPreviewPrice.finalPrice)}
                    </bdi>{' '}
                    {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </>
                ) : (
                  <bdi dir="ltr" className="font-mono-num font-bold text-[#111113]">
                    {formatSar(sigPreviewPrice.finalPrice)} {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </bdi>
                )}
              </span>
              <span>
                <strong>{lang === 'ar' ? 'كركدية:' : 'Hibiscus:'}</strong>{' '}
                {drinkPreviewPrice.isDiscounted ? (
                  <>
                    <bdi dir="ltr" className="font-mono-num font-bold line-through text-red-600 decoration-red-600 decoration-2">
                      {formatSar(drinkPreviewPrice.originalPrice)}
                    </bdi>{' '}
                    ←{' '}
                    <bdi dir="ltr" className="font-mono-num font-bold text-emerald-700">
                      {formatSar(drinkPreviewPrice.finalPrice)}
                    </bdi>{' '}
                    {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </>
                ) : (
                  <bdi dir="ltr" className="font-mono-num font-bold text-[#111113]">
                    {formatSar(drinkPreviewPrice.finalPrice)} {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </bdi>
                )}
              </span>
              <span>
                <strong>{lang === 'ar' ? 'الصلصات:' : 'Sauces:'}</strong>{' '}
                {saucePreviewPrice.isDiscounted ? (
                  <>
                    <bdi dir="ltr" className="font-mono-num font-bold line-through text-red-600 decoration-red-600 decoration-2">
                      {formatSar(saucePreviewPrice.originalPrice)}
                    </bdi>{' '}
                    ←{' '}
                    <bdi dir="ltr" className="font-mono-num font-bold text-emerald-700">
                      {formatSar(saucePreviewPrice.finalPrice)}
                    </bdi>{' '}
                    {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </>
                ) : (
                  <bdi dir="ltr" className="font-mono-num font-bold text-[#111113]">
                    {formatSar(saucePreviewPrice.finalPrice)} {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </bdi>
                )}
              </span>
            </div>
            <div className="text-[11px] text-[#52525B]">
              {lang === 'ar'
                ? `ولاء قيشا سيجنتشر (اشترِ 5 واحصل على السادس مجانًا): خصم المكافأة المجانية يُحسب بالسعر الفعلي بعد الخصم (${formatSar(sigPreviewPrice.finalPrice)} ر.س). اسم العرض: «${LAUNCH_CAMPAIGN_LABEL.ar}».`
                : `GEESHA'S SIGNATURE Loyalty (Buy 5, Get the 6th FREE): free reward uses the effective discounted price (${formatSar(sigPreviewPrice.finalPrice)} SAR). Offer label: "${LAUNCH_CAMPAIGN_LABEL.en}".`}
            </div>
          </div>
        </div>
      </div>

      {/* FUTURE "ثبّتناه" ("WE KEPT IT") PERMANENT 24 SAR GEESHA'S SIGNATURE MODE CARD */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center flex-wrap gap-2">
              <Lock className="w-4 h-4 text-[#111113] shrink-0" />
              <h2 className="text-base font-bold text-[#111113]">
                {lang === 'ar'
                  ? 'وضع «ثبّتناه» (للمستقبل — تثبيت سعر قيشا سيجنتشر 24 ر.س دائمًا)'
                  : '"We Kept It" Mode (Future — Lock GEESHA\'S SIGNATURE at 24 SAR Permanently)'}
              </h2>
              <span
                className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                  keptModeOn ? 'bg-[#111113] text-white' : 'bg-[#F4F4F5] text-[#52525B]'
                }`}
              >
                {keptModeOn
                  ? lang === 'ar'
                    ? 'مفعّل الآن'
                    : 'ACTIVE'
                  : lang === 'ar'
                  ? 'مطفأ — جاهز للتفعيل لاحقاً'
                  : 'OFF — Ready for later'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#5C5C62] leading-relaxed">
              {lang === 'ar'
                ? 'عند تفعيله لاحقاً: يثبّت سعر قيشا سيجنتشر عند 24 ر.س كسعر دائم (ويوقف خصم الافتتاح المؤقت تلقائياً)، ويعرض في الشريط المتحرك أعلى الصفحة:'
                : "When activated later: permanently fixes GEESHA'S SIGNATURE at 24 SAR (auto-disabling the temporary launch discount) and displays in the top moving ticker:"}
            </p>
            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-lg bg-[#111113] text-white text-xs font-semibold">
              <bdi dir="ltr">{KEPT_CAMPAIGN_TAGLINE.en}</bdi>
              <span className="text-[#E8C98F]">·</span>
              <span>{KEPT_CAMPAIGN_TAGLINE.ar}</span>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={keptModeOn}
            disabled={toggling || saving}
            onClick={() => void handleToggleKeptMode()}
            className={`inline-flex items-center gap-3 px-4 py-2.5 rounded-lg border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
              keptModeOn
                ? 'bg-[#111113] text-white border-[#111113] hover:bg-[#27272A]'
                : 'bg-[#FAFAFA] text-[#111113] border-[#D4D4D8] hover:border-[#111113]'
            }`}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                keptModeOn ? 'bg-emerald-500' : 'bg-[#D4D4D8]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                  keptModeOn
                    ? lang === 'ar'
                      ? '-translate-x-4.5'
                      : 'translate-x-4.5'
                    : lang === 'ar'
                    ? '-translate-x-1'
                    : 'translate-x-1'
                }`}
              />
            </span>
            <span>
              {toggling
                ? '...'
                : keptModeOn
                ? lang === 'ar'
                  ? 'وضع «ثبّتناه» مفعّل — اضغط للإيقاف'
                  : '"We Kept It" ON — Turn Off'
                : lang === 'ar'
                ? 'تفعيل وضع «ثبّتناه»'
                : 'Enable "We Kept It"'}
            </span>
          </button>
        </div>
      </div>

      {/* Master Control Header Card (Future Slides Board & Ticker Settings) */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Megaphone className="w-5 h-5 text-[#111113] shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                {lang === 'ar'
                  ? 'إعدادات الشريط المتحرك ولوحة الإعلانات (محفوظة للمستقبل)'
                  : 'Moving Ticker & Saved Offer Slides (Reserved for Future)'}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#5C5C62] leading-relaxed">
              {lang === 'ar'
                ? 'في هذه المرحلة يظهر للعميل الشريط المتحرك أعلى الصفحة فقط، بينما لوحة الشرائح مخفية عن المنيو ومحفوظة هنا لإعادة استخدامها مستقبلاً (مثل Pop-up).'
                : 'Customers currently see only the top moving ticker bar. The slide showcase board is hidden from the customer menu and preserved here for future reuse (e.g. Pop-up).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isTickerVisibleLive}
              disabled={toggling || saving}
              onClick={() => void handleToggleMasterEnabled()}
              className={`inline-flex items-center gap-3 px-4 py-2.5 rounded-lg border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                isTickerVisibleLive
                  ? 'bg-[#111113] text-white border-[#111113] hover:bg-[#27272A]'
                  : 'bg-[#FAFAFA] text-[#111113] border-[#D4D4D8] hover:border-[#111113]'
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                  isTickerVisibleLive ? 'bg-emerald-500' : 'bg-[#D4D4D8]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    isTickerVisibleLive
                      ? lang === 'ar'
                        ? '-translate-x-4.5'
                        : 'translate-x-4.5'
                      : lang === 'ar'
                      ? '-translate-x-1'
                      : 'translate-x-1'
                  }`}
                />
              </span>
              <span>
                {toggling
                  ? '...'
                  : isTickerVisibleLive
                  ? lang === 'ar'
                    ? 'الشريط المتحرك مفعّل — اضغط للإخفاء'
                    : 'Moving Ticker ON — Hide'
                  : lang === 'ar'
                  ? 'الشريط المتحرك مخفي — اضغط للإظهار'
                  : 'Moving Ticker OFF — Show'}
              </span>
            </button>

            <button
              type="button"
              disabled={saving || toggling || !dirty}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-45 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving
                  ? lang === 'ar'
                    ? 'جارٍ الحفظ...'
                    : 'Saving...'
                  : lang === 'ar'
                  ? 'حفظ التعديلات'
                  : 'Save Changes'}
              </span>
            </button>
          </div>
        </div>

        {/* Status Summary & Auto-Rotation Control */}
        <div className="pt-4 border-t border-[#F0F0F2] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5C5C62]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-[#111113]">
              {isTickerVisibleLive
                ? keptModeOn
                  ? lang === 'ar'
                    ? 'الحالة: الشريط المتحرك ظاهر الآن (يعرض حملة «ثبّتناه»)'
                    : 'Status: Ticker LIVE (showing "We Kept It" campaign)'
                  : launchDiscountOn
                  ? lang === 'ar'
                    ? `الحالة: الشريط المتحرك ظاهر الآن (يعرض خصم الافتتاح ${launchPctValue}%)`
                    : `Status: Ticker LIVE (showing ${launchPctValue}% Launch Offer)`
                  : lang === 'ar'
                  ? 'الحالة: الشريط المتحرك ظاهر الآن في منيو العملاء'
                  : 'Status: Ticker LIVE on customer menu'
                : lang === 'ar'
                ? 'الحالة: الشريط المتحرك مخفي عن العملاء حالياً'
                : 'Status: Ticker hidden from customers'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {lang === 'ar'
                ? `${activeSlidesCount} ${activeSlidesCount === 1 ? 'عرض مفعّل' : 'عروض مفعّلة'} من أصل ${draft.slides.length}`
                : `${activeSlidesCount} active of ${draft.slides.length} slides`}
            </span>
            {dirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-700">
                  {lang === 'ar' ? 'توجد تعديلات غير محفوظة' : 'Unsaved edits'}
                </span>
              </>
            )}
          </div>

          <label className="inline-flex items-center gap-2 shrink-0">
            <span className="font-medium text-[#5C5C62]">
              {lang === 'ar' ? 'التنقل التلقائي بين العروض:' : 'Auto-rotate:'}
            </span>
            <select
              value={draft.autoRotateSec}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, autoRotateSec: Number(e.target.value) || 0 }));
                setDirty(true);
              }}
              className="px-2.5 py-1.5 bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg text-xs font-semibold text-[#111113] focus:outline-none focus:border-[#111113]"
            >
              <option value={0}>{lang === 'ar' ? 'يدوي فقط' : 'Manual only'}</option>
              <option value={5}>{lang === 'ar' ? 'كل 5 ثوانٍ' : 'Every 5s'}</option>
              <option value={6}>{lang === 'ar' ? 'كل 6 ثوانٍ' : 'Every 6s'}</option>
              <option value={8}>{lang === 'ar' ? 'كل 8 ثوانٍ' : 'Every 8s'}</option>
              <option value={12}>{lang === 'ar' ? 'كل 12 ثانية' : 'Every 12s'}</option>
            </select>
          </label>
        </div>
      </div>

      {/* Moving Ticker Banner Settings Card */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#F0F0F2]">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#111113]">
              {lang === 'ar'
                ? 'البانر المتحرك العلوي (شريط العروض)'
                : 'Moving Top Offers Banner (Ticker)'}
            </h3>
            <p className="text-xs text-[#71717A] mt-0.5">
              {lang === 'ar'
                ? 'شريط أنيق يتحرك تلقائياً أعلى المنيو بعروض الافتتاح والخصومات (افصل بين الجمل بعلامة ·).'
                : 'A slim smooth-scrolling bar at the top of the menu highlighting offers (separate items with ·).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs font-semibold text-[#111113]">
            <span className="px-2.5 py-1 rounded-md bg-[#F4F4F5] text-[#52525B] text-[11px] font-semibold">
              {lang === 'ar'
                ? 'لوحة الشرائح: مخفية عن العميل حالياً (محفوظة للمستقبل)'
                : 'Slides Board: Hidden from customers (saved for future)'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-[#111113]">
              {lang === 'ar' ? 'نص البانر المتحرك (عربي)' : 'Moving Banner Text (Arabic)'}
            </label>
            <input
              type="text"
              maxLength={360}
              value={draft.tickerTextAr ?? ''}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, tickerTextAr: e.target.value }));
                setDirty(true);
              }}
              placeholder="عرض الافتتاح | OPENING SPECIAL · قيشا سيجنتشر 24 ر.س · اشترِ 5 واحصل على السادس مجانًا"
              className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
            />
          </div>

          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-[#5C5C62]">
              {lang === 'ar'
                ? 'نص البانر المتحرك (إنجليزي — اختياري)'
                : 'Moving Banner Text (English — optional)'}
            </label>
            <input
              type="text"
              dir="ltr"
              maxLength={360}
              value={draft.tickerTextEn ?? ''}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, tickerTextEn: e.target.value }));
                setDirty(true);
              }}
              placeholder="OPENING SPECIAL · GEESHA'S SIGNATURE 24 SAR · Buy 5, Get the 6th FREE"
              className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-[#111113]">
              {lang === 'ar' ? 'سرعة الحركة' : 'Scroll Speed'}
            </label>
            <select
              value={draft.tickerSpeed ?? 'normal'}
              onChange={(e) => {
                setDraft((prev) => ({
                  ...prev,
                  tickerSpeed: e.target.value as PromoTickerSpeed,
                }));
                setDirty(true);
              }}
              className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg font-medium text-[#111113] focus:outline-none focus:bg-white focus:border-[#111113]"
            >
              <option value="slow">{lang === 'ar' ? 'هادئة' : 'Slow'}</option>
              <option value="normal">{lang === 'ar' ? 'متوسطة' : 'Normal'}</option>
              <option value="fast">{lang === 'ar' ? 'سريعة' : 'Fast'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Live Preview Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs sm:text-sm font-bold text-[#111113]">
            {lang === 'ar'
              ? 'معاينة حية للبانر المتحرك ولوحة العروض'
              : 'Live Preview — Moving Banner & Showcase Board'}
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-white border border-[#E6E6E8] rounded-lg">
            <button
              type="button"
              onClick={() => setPreviewLang('ar')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                previewLang === 'ar'
                  ? 'bg-[#111113] text-white'
                  : 'text-[#5C5C62] hover:text-[#111113]'
              }`}
            >
              عربي
            </button>
            <button
              type="button"
              onClick={() => setPreviewLang('en')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                previewLang === 'en'
                  ? 'bg-[#111113] text-white'
                  : 'text-[#5C5C62] hover:text-[#111113]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <div dir={previewLang === 'ar' ? 'rtl' : 'ltr'} className="space-y-3">
          {draft.tickerEnabled !== false && (
            <div className="rounded-xl overflow-hidden border border-[#27272A]">
              <PromoTickerBar lang={previewLang} promoBoard={draft} forceShow />
            </div>
          )}

          {draft.showShowcaseBoard !== false &&
            (draft.slides.length > 0 && selectedSlide ? (
              <PromoShowcaseBoard
                lang={previewLang}
                promoBoard={draft}
                previewSlideId={selectedSlide.id}
                forceShow
              />
            ) : (
              <div className="bg-white border border-dashed border-[#D4D4D8] rounded-2xl p-8 text-center text-sm text-[#5C5C62]">
                {lang === 'ar'
                  ? 'أضف إعلاناً من القوالب الجاهزة أدناه لمعاينته هنا.'
                  : 'Add a slide using the presets below to preview it here.'}
              </div>
            ))}
        </div>
      </div>

      {/* Slides List + Selected Slide Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Slides Stack & Quick Presets */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#111113]">
                {lang === 'ar' ? 'شرائح الإعلانات' : 'Offer Slides'} ({draft.slides.length}/6)
              </h3>
            </div>

            {draft.slides.length === 0 ? (
              <p className="text-xs text-[#71717A] py-4 text-center">
                {lang === 'ar' ? 'لا توجد إعلانات حالياً.' : 'No slides yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {draft.slides.map((slide, idx) => {
                  const isSelected = selectedSlide?.id === slide.id;
                  const label =
                    lang === 'ar'
                      ? slide.titleAr.trim() || slide.titleEn.trim() || 'إعلان بدون عنوان'
                      : slide.titleEn.trim() || slide.titleAr.trim() || 'Untitled Offer';
                  return (
                    <div
                      key={slide.id}
                      className={`rounded-lg border p-3 transition-colors ${
                        isSelected
                          ? 'bg-[#FAFAFA] border-[#111113]'
                          : 'bg-white border-[#E6E6E8] hover:border-[#A1A1AA]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedSlideId(slide.id)}
                          className="text-start min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="text-xs font-bold text-[#111113] truncate">{label}</div>
                          <div className="text-[11px] text-[#71717A] mt-0.5 flex items-center gap-1.5">
                            <span>
                              {slide.active
                                ? lang === 'ar'
                                  ? 'مفعّل'
                                  : 'Active'
                                : lang === 'ar'
                                ? 'مخفي'
                                : 'Hidden'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {THEME_OPTIONS.find((t) => t.id === slide.theme)?.[
                                lang === 'ar' ? 'labelAr' : 'labelEn'
                              ] ?? slide.theme}
                            </span>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleSlideActive(slide.id)}
                            aria-label={
                              slide.active
                                ? lang === 'ar'
                                  ? `إخفاء الإعلان: ${label}`
                                  : `Hide slide: ${label}`
                                : lang === 'ar'
                                ? `إظهار الإعلان: ${label}`
                                : `Show slide: ${label}`
                            }
                            title={
                              slide.active
                                ? lang === 'ar'
                                  ? 'إخفاء هذا الإعلان'
                                  : 'Hide slide'
                                : lang === 'ar'
                                ? 'إظهار هذا الإعلان'
                                : 'Show slide'
                            }
                            className="p-1.5 rounded-md text-[#5C5C62] hover:text-[#111113] hover:bg-[#F0F0F2] cursor-pointer"
                          >
                            {slide.active ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveSlide(idx, -1)}
                            aria-label={lang === 'ar' ? `تحريك لأعلى: ${label}` : `Move up: ${label}`}
                            title={lang === 'ar' ? 'تحريك لأعلى' : 'Move up'}
                            className="p-1.5 rounded-md text-[#5C5C62] hover:text-[#111113] hover:bg-[#F0F0F2] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draft.slides.length - 1}
                            onClick={() => handleMoveSlide(idx, 1)}
                            aria-label={lang === 'ar' ? `تحريك لأسفل: ${label}` : `Move down: ${label}`}
                            title={lang === 'ar' ? 'تحريك لأسفل' : 'Move down'}
                            className="p-1.5 rounded-md text-[#5C5C62] hover:text-[#111113] hover:bg-[#F0F0F2] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSlide(slide.id)}
                            aria-label={lang === 'ar' ? `حذف الإعلان: ${label}` : `Delete slide: ${label}`}
                            title={lang === 'ar' ? 'حذف الإعلان' : 'Delete slide'}
                            className="p-1.5 rounded-md text-[#5C5C62] hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick-Add Templates */}
            <div className="pt-3 border-t border-[#F0F0F2] space-y-2">
              <div className="text-[11px] font-semibold text-[#71717A]">
                {lang === 'ar' ? 'إضافة سريعة من قالب جاهز:' : 'Quick add from template:'}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  disabled={draft.slides.length >= 6}
                  onClick={() => handleAddPreset('opening')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#111113] hover:bg-[#27272A] disabled:opacity-45 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'قالب عرض الافتتاح' : 'Grand Opening Offer'}</span>
                </button>
                <button
                  type="button"
                  disabled={draft.slides.length >= 6}
                  onClick={() => handleAddPreset('discount')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#FAFAFA] hover:bg-[#F0F0F2] disabled:opacity-45 text-[#111113] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'قالب خصم لفترة محدودة' : 'Limited-Time Discount'}</span>
                </button>
                <button
                  type="button"
                  disabled={draft.slides.length >= 6}
                  onClick={() => handleAddPreset('new_item')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#FAFAFA] hover:bg-[#F0F0F2] disabled:opacity-45 text-[#111113] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'قالب صنف جديد / إعلان عام' : 'New Launch / Announcement'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Selected Slide Editor */}
        <div className="lg:col-span-8">
          {selectedSlide ? (
            <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F0F0F2]">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#111113]">
                    {lang === 'ar' ? 'تعديل تفاصيل الإعلان المحدد' : 'Edit Selected Slide'}
                  </h3>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    {lang === 'ar'
                      ? 'الحقول الإنجليزية اختيارية — إن تركتها فارغة سيظهر النص العربي تلقائياً.'
                      : 'English fields are optional — Arabic text displays automatically if left blank.'}
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#111113] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedSlide.active}
                    onChange={(e) => updateSelectedSlide({ active: e.target.checked })}
                    className="w-4 h-4 accent-[#111113] rounded cursor-pointer"
                  />
                  <span>{lang === 'ar' ? 'إظهار هذا الإعلان' : 'Show this slide'}</span>
                </label>
              </div>

              {/* Theme Picker */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111113]">
                  {lang === 'ar' ? 'تصميم وألوان اللوحة' : 'Board Palette'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {THEME_OPTIONS.map((opt) => {
                    const isPicked = selectedSlide.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateSelectedSlide({ theme: opt.id })}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isPicked
                            ? 'border-[#111113] bg-[#FAFAFA] text-[#111113]'
                            : 'border-[#E6E6E8] bg-white text-[#5C5C62] hover:border-[#A1A1AA]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-full border shrink-0 ${opt.swatchClass}`}
                        />
                        <span className="truncate">
                          {lang === 'ar' ? opt.labelAr : opt.labelEn}
                        </span>
                        {isPicked && <Check className="w-3.5 h-3.5 ms-auto shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Arabic & English Text Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111113]">
                    {lang === 'ar' ? 'المناسبة / التصنيف (عربي)' : 'Occasion Label (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={selectedSlide.eyebrowAr}
                    onChange={(e) => updateSelectedSlide({ eyebrowAr: e.target.value })}
                    placeholder="مثال: بمناسبة الافتتاح"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5C5C62]">
                    {lang === 'ar' ? 'المناسبة (إنجليزي — اختياري)' : 'Occasion Label (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={60}
                    value={selectedSlide.eyebrowEn}
                    onChange={(e) => updateSelectedSlide({ eyebrowEn: e.target.value })}
                    placeholder="e.g. Grand Opening"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111113]">
                    {lang === 'ar' ? 'العنوان الرئيسي للإعلان (عربي) *' : 'Headline (Arabic) *'}
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={selectedSlide.titleAr}
                    onChange={(e) => updateSelectedSlide({ titleAr: e.target.value })}
                    placeholder="مثال: عرض الافتتاح — قيشا سيجنتشر + صوص إضافي"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5C5C62]">
                    {lang === 'ar' ? 'العنوان الرئيسي (إنجليزي — اختياري)' : 'Headline (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={140}
                    value={selectedSlide.titleEn}
                    onChange={(e) => updateSelectedSlide({ titleEn: e.target.value })}
                    placeholder="e.g. Grand Opening Specials"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111113]">
                    {lang === 'ar' ? 'تفاصيل العرض (عربي)' : 'Offer Details (Arabic)'}
                  </label>
                  <textarea
                    rows={3}
                    maxLength={280}
                    value={selectedSlide.subtitleAr}
                    onChange={(e) => updateSelectedSlide({ subtitleAr: e.target.value })}
                    placeholder="اشرح العرض بوضوح للعميل..."
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113] resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5C5C62]">
                    {lang === 'ar' ? 'تفاصيل العرض (إنجليزي — اختياري)' : 'Offer Details (English)'}
                  </label>
                  <textarea
                    rows={3}
                    dir="ltr"
                    maxLength={280}
                    value={selectedSlide.subtitleEn}
                    onChange={(e) => updateSelectedSlide({ subtitleEn: e.target.value })}
                    placeholder="Short description in English..."
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113] resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111113]">
                    {lang === 'ar' ? 'العبارة البارزة / نسبة الخصم (عربي)' : 'Highlight Callout (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={48}
                    value={selectedSlide.highlightAr || ''}
                    onChange={(e) => updateSelectedSlide({ highlightAr: e.target.value })}
                    placeholder="مثال: خصم 20% أو 5 + 1 مجاناً"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5C5C62]">
                    {lang === 'ar' ? 'العبارة البارزة (إنجليزي — اختياري)' : 'Highlight Callout (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={48}
                    value={selectedSlide.highlightEn || ''}
                    onChange={(e) => updateSelectedSlide({ highlightEn: e.target.value })}
                    placeholder="e.g. 20% OFF"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#111113]">
                    {lang === 'ar' ? 'مدة أو شرط العرض (عربي)' : 'Validity / Timing Note (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={selectedSlide.validUntilAr || ''}
                    onChange={(e) => updateSelectedSlide({ validUntilAr: e.target.value })}
                    placeholder="مثال: حتى نهاية الأسبوع · يومياً من 4 مساءً"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5C5C62]">
                    {lang === 'ar' ? 'مدة العرض (إنجليزي — اختياري)' : 'Validity / Timing Note (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={100}
                    value={selectedSlide.validUntilEn || ''}
                    onChange={(e) => updateSelectedSlide({ validUntilEn: e.target.value })}
                    placeholder="e.g. Valid through Sunday"
                    className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                  />
                </div>
              </div>

              {/* Optional CTA Button Routing */}
              <div className="pt-4 border-t border-[#F0F0F2] space-y-3">
                <div className="text-xs font-bold text-[#111113]">
                  {lang === 'ar' ? 'زر الانتقال السريع (اختياري)' : 'Quick Action Button (Optional)'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#5C5C62]">
                      {lang === 'ar' ? 'عند الضغط على الزر:' : 'Button Action:'}
                    </label>
                    <select
                      value={selectedSlide.ctaTargetType || 'none'}
                      onChange={(e) => {
                        const nextType = e.target.value as PromoCtaTargetType;
                        const defaultTarget =
                          nextType === 'product'
                            ? products[0]?.id || ''
                            : nextType === 'category'
                            ? categories[0]?.id || ''
                            : '';
                        updateSelectedSlide({
                          ctaTargetType: nextType,
                          ctaTargetId: defaultTarget,
                        });
                      }}
                      className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                    >
                      <option value="none">
                        {lang === 'ar' ? 'بدون زر (إعلان للعرض فقط)' : 'No button (Announcement only)'}
                      </option>
                      <option value="product">
                        {lang === 'ar' ? 'فتح صنف محدد للطلب فوراً' : 'Open a specific product'}
                      </option>
                      <option value="category">
                        {lang === 'ar' ? 'الانتقال إلى قسم محدد' : 'Jump to a menu category'}
                      </option>
                    </select>
                  </div>

                  {selectedSlide.ctaTargetType === 'product' && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#5C5C62]">
                        {lang === 'ar' ? 'اختر الصنف:' : 'Select Product:'}
                      </label>
                      <select
                        value={selectedSlide.ctaTargetId || ''}
                        onChange={(e) => updateSelectedSlide({ ctaTargetId: e.target.value })}
                        className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {lang === 'ar' ? p.nameAr : p.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {selectedSlide.ctaTargetType === 'category' && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#5C5C62]">
                        {lang === 'ar' ? 'اختر القسم:' : 'Select Category:'}
                      </label>
                      <select
                        value={selectedSlide.ctaTargetId || ''}
                        onChange={(e) => updateSelectedSlide({ ctaTargetId: e.target.value })}
                        className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {lang === 'ar' ? c.nameAr : c.nameEn}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {selectedSlide.ctaTargetType && selectedSlide.ctaTargetType !== 'none' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#5C5C62]">
                        {lang === 'ar' ? 'نص الزر (عربي)' : 'Button Text (Arabic)'}
                      </label>
                      <input
                        type="text"
                        maxLength={48}
                        value={selectedSlide.ctaLabelAr || ''}
                        onChange={(e) => updateSelectedSlide({ ctaLabelAr: e.target.value })}
                        placeholder="مثال: اطلب العرض الآن"
                        className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#5C5C62]">
                        {lang === 'ar' ? 'نص الزر (إنجليزي — اختياري)' : 'Button Text (English)'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={48}
                        value={selectedSlide.ctaLabelEn || ''}
                        onChange={(e) => updateSelectedSlide({ ctaLabelEn: e.target.value })}
                        placeholder="e.g. Order Now"
                        className="w-full px-3 py-2 text-sm bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg focus:outline-none focus:bg-white focus:border-[#111113]"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Banner Image Upload or Quick Product Photo Picker */}
              <div className="pt-4 border-t border-[#F0F0F2] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#111113]">
                    {lang === 'ar' ? 'صورة الإعلان (اختياري)' : 'Banner Photo (Optional)'}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FAFAFA] hover:bg-[#F0F0F2] text-[#111113] border border-[#E6E6E8] rounded-lg cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingImage
                          ? '...'
                          : lang === 'ar'
                          ? 'رفع صورة من جهازك'
                          : 'Upload Photo'}
                      </span>
                    </button>
                    {selectedSlide.imageUrl && (
                      <button
                        type="button"
                        onClick={() => updateSelectedSlide({ imageUrl: '' })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#5C5C62] hover:text-red-600 border border-[#E6E6E8] rounded-lg cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'بدون صورة' : 'Remove Photo'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {productPhotoChoices.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#71717A] flex items-center gap-1">
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'ar'
                          ? 'أو اختر صورة جاهزة من أصناف المنيو:'
                          : 'Or pick a ready photo from your menu:'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {productPhotoChoices.map((p) => {
                        const isPicked = selectedSlide.imageUrl === p.imageUrl;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => updateSelectedSlide({ imageUrl: p.imageUrl })}
                            className={`relative w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                              isPicked
                                ? 'border-[#111113] scale-[1.03]'
                                : 'border-[#E6E6E8] hover:border-[#A1A1AA]'
                            }`}
                            title={lang === 'ar' ? p.nameAr : p.nameEn}
                          >
                            <img
                              src={p.imageUrl}
                              alt={lang === 'ar' ? p.nameAr : p.nameEn}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-[#E6E6E8] rounded-xl p-8 text-center text-sm text-[#5C5C62]">
              {lang === 'ar'
                ? 'اختر إعلاناً من القائمة أو أضف إعلاناً جديداً للتعديل.'
                : 'Select a slide or create a new one to start editing.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

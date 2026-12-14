import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  Check,
  Clock,
  Eye,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  Volume2,
  X,
} from 'lucide-react';
import {
  type AppView,
  type CartItem,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type OrderStatus,
  type SubmittedOrderReceipt,
} from '../types/menu';
import { t } from '../i18n/translations';
import {
  DEFAULT_PRODUCT_IMAGES,
  OFFICIAL_ALLERGEN_LIST,
  PRODUCT_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
} from '../catalog/defaultMenu';
import {
  bindAutoAudioUnlock,
  startCustomerReadyAlarm,
  stopCustomerReadyAlarm,
  triggerCustomerReadyPulse,
  unlockAudioAlerts,
} from '../lib/alertSound';
import { BrandLogo } from './BrandLogo';
import { ProductImage } from './ProductImage';
import { ProductDetailModal } from './ProductDetailModal';
import { OrderCartDrawer } from './OrderCartDrawer';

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

const ACTIVE_RECEIPT_KEY = 'geesha_active_receipt_v1';

function readStoredReceipt(): SubmittedOrderReceipt | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_RECEIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SubmittedOrderReceipt;
    if (
      parsed &&
      parsed.order &&
      typeof parsed.order.id === 'string' &&
      typeof parsed.trackingToken === 'string' &&
      parsed.order.status !== 'completed' &&
      parsed.order.status !== 'cancelled'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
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
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<SubmittedOrderReceipt | null>(() =>
    mode === 'preview' ? null : readStoredReceipt()
  );
  const [readyAlertOpen, setReadyAlertOpen] = useState(false);
  const [addedToast, setAddedToast] = useState<string | null>(null);
  const alertedReadyOrderIdRef = useRef<string | null>(null);

  const orderingEnabled = mode !== 'preview';

  // Unlock browser audio on first customer interaction so Smart Buzzer can chime later
  useEffect(() => {
    if (!orderingEnabled) return;
    return bindAutoAudioUnlock();
  }, [orderingEnabled]);

  // Persist active non-terminal receipt in sessionStorage across accidental page reloads
  useEffect(() => {
    if (!orderingEnabled) return;
    try {
      if (
        activeReceipt &&
        activeReceipt.order.status !== 'completed' &&
        activeReceipt.order.status !== 'cancelled'
      ) {
        window.sessionStorage.setItem(ACTIVE_RECEIPT_KEY, JSON.stringify(activeReceipt));
      } else {
        window.sessionStorage.removeItem(ACTIVE_RECEIPT_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, [activeReceipt, orderingEnabled]);

  // Keep phone screen awake while waiting for order preparation if browser supports Wake Lock
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) return;
    const status = activeReceipt.order.status;
    if (status !== 'new' && status !== 'preparing') return;

    let wakeLock: { release: () => Promise<void> } | null = null;
    const navWithWake = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (navWithWake.wakeLock) {
      void navWithWake.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLock = sentinel;
        })
        .catch(() => {});
    }
    return () => {
      if (wakeLock) {
        void wakeLock.release().catch(() => {});
      }
    };
  }, [activeReceipt?.order.id, activeReceipt?.order.status, orderingEnabled]);

  // Clean up buzzer alarm on unmount
  useEffect(() => {
    return () => {
      stopCustomerReadyAlarm();
    };
  }, []);

  const triggerAddedToast = useCallback((label: string) => {
    setAddedToast(label);
    window.setTimeout(() => {
      setAddedToast((prev) => (prev === label ? null : prev));
    }, 1800);
  }, []);

  const handleAddToCart = useCallback(
    (incoming: CartItem) => {
      setCart((prev) => {
        const idx = prev.findIndex((i) => i.cartKey === incoming.cartKey);
        if (idx === -1) {
          return [...prev, incoming];
        }
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.min(20, next[idx].quantity + incoming.quantity),
        };
        return next;
      });
      triggerAddedToast(lang === 'ar' ? incoming.nameAr : incoming.nameEn);
    },
    [lang, triggerAddedToast]
  );

  const handleUpdateCartQty = useCallback((cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey
            ? { ...item, quantity: Math.min(20, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const handleRemoveCartItem = useCallback((cartKey: string) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey));
  }, []);

  const handleQuickAddProduct = useCallback(
    (product: MenuProduct, size: 'standard' | 'small' | 'large') => {
      if (!orderingEnabled || !product.available || product.price === null) return;
      const unitPrice =
        size === 'large' ? product.largePrice ?? product.price : product.price;
      const sizeLabel =
        size === 'large'
          ? product.largeSizeLabel || '26 oz'
          : size === 'small'
          ? product.smallSizeLabel || '20 oz'
          : product.volumeMl !== null
          ? `${product.volumeApprox ? '~' : ''}${product.volumeMl} ml`
          : undefined;
      const cartKey = `product|${product.id}|${size}|||`;
      handleAddToCart({
        cartKey,
        kind: 'product',
        itemId: product.id,
        nameAr: product.nameAr,
        nameEn: product.nameEn,
        size,
        sizeLabel,
        unitPrice,
        quantity: 1,
      });
    },
    [handleAddToCart, orderingEnabled]
  );

  const handleQuickAddSauce = useCallback(
    (sauce: MenuModifier) => {
      if (!orderingEnabled) return;
      const price = sauce.price ?? defaultToppingPrice;
      const cleanAr = stripSizeParens(sauce.nameAr);
      const cleanEn = stripSizeParens(sauce.nameEn);
      const cartKey = `sauce|${sauce.id}`;
      handleAddToCart({
        cartKey,
        kind: 'sauce',
        itemId: sauce.id,
        nameAr: cleanAr,
        nameEn: cleanEn,
        size: 'standard',
        sizeLabel: '60 ml',
        unitPrice: price,
        quantity: 1,
      });
    },
    [defaultToppingPrice, handleAddToCart, orderingEnabled]
  );

  // Trigger Smart Buzzer alarm + overlay whenever active order enters 'ready' status
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) return;
    const { id, status } = activeReceipt.order;
    if (status === 'ready' && alertedReadyOrderIdRef.current !== id) {
      alertedReadyOrderIdRef.current = id;
      setReadyAlertOpen(true);
      startCustomerReadyAlarm(5);
    } else if (status === 'completed' || status === 'cancelled') {
      stopCustomerReadyAlarm();
      setReadyAlertOpen(false);
    }
  }, [activeReceipt, orderingEnabled]);

  const handleReceiptStatusUpdated = useCallback((status: OrderStatus) => {
    setActiveReceipt((prev) =>
      prev ? { ...prev, order: { ...prev.order, status } } : prev
    );
  }, []);

  const handleDismissReadyAlert = useCallback(() => {
    stopCustomerReadyAlarm();
    setReadyAlertOpen(false);
  }, []);

  const cartItemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );
  const cartTotal = useMemo(
    () => Number(cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2)),
    [cart]
  );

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

  const currencyLabel = lang === 'ar' ? 'ر.س' : 'SAR';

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

      {/* Brand Digital QR Menu Header */}
      <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo lang={lang} heightClass="h-9 sm:h-10" className="shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-sm sm:text-base font-bold text-[#111113] truncate">
                {t(lang, 'brandFull')}
              </div>
              <div className="text-[11px] sm:text-xs text-[#71717A] tracking-wide truncate">
                {lang === 'ar' ? "GEESHA'S BITE MENU" : 'قائمة قيشا بايتز'}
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

      {/* Menu Title + Order-at-Cashier Guidance + Quick Search + Category Bar */}
      <section className="bg-white border-b border-[#E6E6E8] md:sticky md:top-16 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#111113]">
                {lang === 'ar' ? 'قائمة الطعام' : 'Our Menu'}
              </h1>
              <p className="text-xs text-[#5C5C62] mt-0.5">
                {lang === 'ar'
                  ? 'اختر أصنافك وأرسل طلبك مباشرة إلى الفود ترك، والدفع عند الاستلام.'
                  : 'Pick your items and send your order straight to our food truck — pay at pickup.'}
              </p>
            </div>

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

      {/* Main Digital QR Menu Content (Pure Read-Only Display) */}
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
                const catSecondary = formatTabLabel(
                  lang === 'ar' ? category.nameEn : category.nameAr
                );
                const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

                if (searchQuery.trim() && filteredSauces.length === 0) {
                  return null;
                }

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-3 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                          {catSecondary &&
                            catSecondary.toLowerCase() !== catTitle.toLowerCase() && (
                              <span className="text-xs font-display font-semibold tracking-wider text-[#71717A] uppercase">
                                {catSecondary}
                              </span>
                            )}
                        </div>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-sm font-bold text-[#111113] shrink-0">
                        60 {t(lang, 'ml')} · {defaultToppingPrice} {currencyLabel}
                      </span>
                    </div>

                    {filteredSauces.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {filteredSauces.map((sauce, idx) => {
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
                                      <span className="font-mono-num text-xs text-[#71717A] me-1.5">
                                        {idx + 1}.
                                      </span>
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
                                    {lang === 'ar' ? meta.ar : meta.en}
                                  </p>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                <span className="font-mono-num text-base font-bold text-[#111113]">
                                  {sauce.price ?? defaultToppingPrice}{' '}
                                  <span className="text-xs font-semibold text-[#5C5C62]">
                                    {currencyLabel}
                                  </span>
                                </span>
                                {orderingEnabled ? (
                                  (() => {
                                    const sKey = `sauce|${sauce.id}`;
                                    const inCart = cart.find((c) => c.cartKey === sKey);
                                    if (inCart) {
                                      return (
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleUpdateCartQty(sKey, -1)}
                                            aria-label={lang === 'ar' ? 'تقليل' : 'Decrease'}
                                            className="w-8 h-8 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] flex items-center justify-center text-[#111113] cursor-pointer"
                                          >
                                            <Minus className="w-3.5 h-3.5" />
                                          </button>
                                          <span className="font-mono-num w-5 text-center text-xs font-bold text-[#111113]">
                                            {inCart.quantity}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleUpdateCartQty(sKey, 1)}
                                            aria-label={lang === 'ar' ? 'زيادة' : 'Increase'}
                                            className="w-8 h-8 rounded-lg bg-[#111113] text-white hover:bg-[#27272A] flex items-center justify-center cursor-pointer"
                                          >
                                            <Plus className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      );
                                    }
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => handleQuickAddSauce(sauce)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>{lang === 'ar' ? 'إضافة' : 'Add'}</span>
                                      </button>
                                    );
                                  })()
                                ) : (
                                  <span className="text-[11px] text-[#71717A]">
                                    {lang === 'ar' ? 'علبة صلصة' : 'Sauce Cup'}
                                  </span>
                                )}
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
              const catSecondary = formatTabLabel(
                lang === 'ar' ? category.nameEn : category.nameAr
              );
              const catSub = lang === 'ar' ? category.subtitleAr : category.subtitleEn;

              // 2. SIGNATURE CUP SECTION — Featured Official Photo & Read-Only Spec (24 SAR)
              if (category.id === 'cat_signature' && catProducts.length === 1) {
                const sig = catProducts[0];
                const sigPhoto = resolveProductPhoto(sig);
                const sigTitle = lang === 'ar' ? sig.nameAr : sig.nameEn;
                const sigSecondary = lang === 'ar' ? sig.nameEn : sig.nameAr;

                const sigCups = modifiers
                  .filter(
                    (m) =>
                      m.active &&
                      m.isApproved &&
                      m.type === 'flavor' &&
                      m.productIds.includes(sig.id)
                  )
                  .sort((a, b) => a.sortOrder - b.sortOrder);
                const sigBowls = modifiers
                  .filter(
                    (m) =>
                      m.active &&
                      m.isApproved &&
                      m.type === 'option' &&
                      m.productIds.includes(sig.id)
                  )
                  .sort((a, b) => a.sortOrder - b.sortOrder);

                const cupNames =
                  sigCups.length > 0
                    ? sigCups.map((c) => (lang === 'ar' ? c.nameAr : c.nameEn)).join(' · ')
                    : lang === 'ar'
                    ? 'كركدية · موهيتو انريجي · آيس تي'
                    : 'Hibiscus · Energy Mojito · Iced Tea';
                const bowlNames =
                  sigBowls.length > 0
                    ? sigBowls.map((b) => (lang === 'ar' ? b.nameAr : b.nameEn)).join(' · ')
                    : lang === 'ar'
                    ? 'بان كيك · لحوح · بطاطس'
                    : 'Pancake · Lahoh · Fries';

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                          {catSecondary &&
                            catSecondary.toLowerCase() !== catTitle.toLowerCase() && (
                              <span className="text-xs font-display font-semibold tracking-wider text-[#71717A] uppercase">
                                {catSecondary}
                              </span>
                            )}
                        </div>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      {sig.price !== null && (
                        <span className="font-mono-num text-base font-bold text-[#111113] shrink-0">
                          {sig.price} {currencyLabel}
                        </span>
                      )}
                    </div>

                    <article
                      onClick={() => setSelectedProduct(sig)}
                      className={`group bg-white border-2 border-[#111113] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 transition-colors cursor-pointer ${
                        !sig.available ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="md:col-span-5 bg-[#F4F4F5] flex items-center justify-center p-4 min-h-[260px] md:min-h-[300px] relative">
                        <img
                          src={sigPhoto.src}
                          alt={sigTitle}
                          referrerPolicy="no-referrer"
                          className="max-h-[280px] w-auto object-contain rounded-lg"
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
                        <div className="space-y-3.5">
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
                                  {currencyLabel}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="text-xs sm:text-sm font-medium text-[#111113] tabular-nums">
                            {lang === 'ar'
                              ? 'الكاسة 700 مل  ·  الصحن 500 مل'
                              : 'Cup 700 ml  ·  Bowl 500 ml'}
                          </div>

                          {/* Clean Read-Only Composition Lines */}
                          <div className="pt-2 border-t border-[#F0F0F2] space-y-1.5 text-xs sm:text-sm text-[#5C5C62]">
                            <p>
                              <span className="font-semibold text-[#111113]">
                                {lang === 'ar' ? 'الكوب: ' : 'Cup: '}
                              </span>
                              {cupNames}
                            </p>
                            <p>
                              <span className="font-semibold text-[#111113]">
                                {lang === 'ar' ? 'الصحن: ' : 'Bowl: '}
                              </span>
                              {bowlNames}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-[#5C5C62]">
                            {lang === 'ar'
                              ? `إضافة علبة صلصة (60 مل): ${defaultToppingPrice} ر.س`
                              : `Extra 60 ml sauce cup: ${defaultToppingPrice} SAR`}
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0">
                            <Plus className="w-3.5 h-3.5" />
                            <span>
                              {orderingEnabled && sig.available
                                ? lang === 'ar'
                                  ? 'اختر وأضف للطلب'
                                  : 'Customize & Order'
                                : lang === 'ar'
                                ? 'عرض التفاصيل'
                                : 'View details'}
                            </span>
                          </span>
                        </div>
                      </div>
                    </article>
                  </section>
                );
              }

              // 3. STANDARD SECTIONS — Drinks, Baked Goods & Savories (Small/Large), Cheesecake
              const isDrinksSection = category.id === 'cat_drinks';

              return (
                <section key={category.id} className="space-y-4">
                  <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                    <div>
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSecondary &&
                          catSecondary.toLowerCase() !== catTitle.toLowerCase() && (
                            <span className="text-xs font-display font-semibold tracking-wider text-[#71717A] uppercase">
                              {catSecondary}
                            </span>
                          )}
                      </div>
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
                      const hasDualSize =
                        product.price !== null &&
                        product.largePrice !== null &&
                        product.largePrice !== undefined;
                      const productFlavors = modifiers
                        .filter(
                          (m) =>
                            m.active &&
                            m.isApproved &&
                            m.type === 'flavor' &&
                            m.productIds.includes(product.id)
                        )
                        .sort((a, b) => a.sortOrder - b.sortOrder);
                      const hasFlavorChoice = productFlavors.length > 0;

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

                              {hasFlavorChoice && (
                                <p className="text-xs text-[#111113] font-medium mt-2">
                                  <span className="text-[#71717A] font-normal">
                                    {lang === 'ar' ? 'النكهات: ' : 'Flavors: '}
                                  </span>
                                  {productFlavors
                                    .map((f) => (lang === 'ar' ? f.nameAr : f.nameEn))
                                    .join(' · ')}
                                </p>
                              )}

                              {allergen && (
                                <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-[#5C5C62]">
                                  <AlertCircle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                                  <span>
                                    <strong className="text-[#111113] font-semibold">
                                      {lang === 'ar' ? 'الحساسية: ' : 'Allergens: '}
                                    </strong>
                                    {lang === 'ar' ? allergen.ar : allergen.en}
                                  </span>
                                </div>
                              )}
                            </div>

                            {/* Price Footer (Single Price OR Dual Small/Large Quick-Add) */}
                            {hasDualSize ? (
                              <div className="pt-3 border-t border-[#F2F2F4] grid grid-cols-2 gap-2.5">
                                <button
                                  type="button"
                                  disabled={!orderingEnabled || !product.available}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickAddProduct(product, 'small');
                                  }}
                                  className="text-start bg-[#FAFAFA] hover:bg-[#111113] hover:text-white disabled:opacity-60 border border-[#E6E6E8] hover:border-[#111113] rounded-lg px-3 py-2 transition-colors cursor-pointer group/size"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[11px] text-[#71717A] group-hover/size:text-white/75">
                                    <span>
                                      {lang === 'ar' ? 'صغير' : 'Small'} (
                                      {product.smallSizeLabel || '20 oz'})
                                    </span>
                                    {orderingEnabled && product.available && (
                                      <Plus className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </div>
                                  <div className="font-mono-num text-base font-bold mt-0.5">
                                    {product.price}{' '}
                                    <span className="text-[11px] font-semibold opacity-75">
                                      {currencyLabel}
                                    </span>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  disabled={!orderingEnabled || !product.available}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleQuickAddProduct(product, 'large');
                                  }}
                                  className="text-start bg-[#FAFAFA] hover:bg-[#111113] hover:text-white disabled:opacity-60 border border-[#E6E6E8] hover:border-[#111113] rounded-lg px-3 py-2 transition-colors cursor-pointer group/size"
                                >
                                  <div className="flex items-center justify-between gap-1 text-[11px] text-[#71717A] group-hover/size:text-white/75">
                                    <span>
                                      {lang === 'ar' ? 'كبير' : 'Large'} (
                                      {product.largeSizeLabel || '26 oz'})
                                    </span>
                                    {orderingEnabled && product.available && (
                                      <Plus className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </div>
                                  <div className="font-mono-num text-base font-bold mt-0.5">
                                    {product.largePrice}{' '}
                                    <span className="text-[11px] font-semibold opacity-75">
                                      {currencyLabel}
                                    </span>
                                  </div>
                                </button>
                              </div>
                            ) : (
                              <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                {product.price !== null ? (
                                  <div className="font-mono-num text-xl font-bold text-[#111113]">
                                    {product.price}{' '}
                                    <span className="text-xs font-semibold text-[#5C5C62]">
                                      {currencyLabel}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-xs font-semibold text-[#5C5C62]">
                                    {t(lang, 'priceAtCounter')}
                                  </span>
                                )}

                                {orderingEnabled && product.available && product.price !== null ? (
                                  hasFlavorChoice ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedProduct(product);
                                      }}
                                      className="inline-flex items-center gap-1 px-3.5 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>
                                        {lang === 'ar' ? 'اختر النكهة' : 'Choose Flavor'}
                                      </span>
                                    </button>
                                  ) : (
                                    (() => {
                                      const pKey = `product|${product.id}|standard|||`;
                                      const inCart = cart.find((c) => c.cartKey === pKey);
                                      if (inCart) {
                                        return (
                                          <div
                                            className="flex items-center gap-1.5"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => handleUpdateCartQty(pKey, -1)}
                                              aria-label={lang === 'ar' ? 'تقليل' : 'Decrease'}
                                              className="w-8 h-8 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] flex items-center justify-center text-[#111113] cursor-pointer"
                                            >
                                              <Minus className="w-3.5 h-3.5" />
                                            </button>
                                            <span className="font-mono-num w-5 text-center text-xs font-bold text-[#111113]">
                                              {inCart.quantity}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => handleUpdateCartQty(pKey, 1)}
                                              aria-label={lang === 'ar' ? 'زيادة' : 'Increase'}
                                              className="w-8 h-8 rounded-lg bg-[#111113] text-white hover:bg-[#27272A] flex items-center justify-center cursor-pointer"
                                            >
                                              <Plus className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        );
                                      }
                                      return (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleQuickAddProduct(product, 'standard');
                                          }}
                                          className="inline-flex items-center gap-1 px-3.5 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                          <span>{lang === 'ar' ? 'إضافة للطلب' : 'Add'}</span>
                                        </button>
                                      );
                                    })()
                                  )
                                ) : (
                                  <span className="text-xs font-medium text-[#71717A] group-hover:text-[#111113] transition-colors shrink-0">
                                    {lang === 'ar' ? 'التفاصيل' : 'Details'}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {/* Official Caffeine / Energy Drinks Notice directly under Beverages */}
                  {isDrinksSection && (
                    <div className="bg-white border border-[#111113] rounded-xl p-4 sm:p-5 flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[#111113] shrink-0 mt-0.5" />
                      <div className="space-y-1 text-xs sm:text-sm leading-relaxed">
                        <div className="font-bold text-[#111113]">
                          {lang === 'ar'
                            ? 'تنبيه | IMPORTANT NOTICE'
                            : 'IMPORTANT NOTICE | تنبيه'}
                        </div>
                        <p className="text-[#3F3F46]">
                          {lang === 'ar'
                            ? 'بعض مشروباتنا تحتوي على الكافيين ومشروبات الطاقة (Energy Drinks). يرجى الانتباه عند الطلب، خاصّةً للأطفال والحوامل والأشخاص الحساسين للكافيين أو الذين يُنصحون بتجنب المنبهات.'
                            : 'Some of our beverages contain caffeine and Energy Drinks. Please be mindful when ordering, especially for children, pregnant women, and individuals sensitive to caffeine or advised to avoid stimulants.'}
                        </p>
                      </div>
                    </div>
                  )}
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

            {/* Official Allergen Information Section (Verbatim from Geesha's Bite PDF) */}
            <section className="bg-white border border-[#E6E6E8] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3 pb-3 border-b border-[#F0F0F2]">
                <ShieldAlert className="w-5 h-5 text-[#111113] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                    {lang === 'ar'
                      ? 'مسببات الحساسية | ALLERGEN INFORMATION'
                      : 'ALLERGEN INFORMATION | مسببات الحساسية'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5C5C62] mt-1">
                    {lang === 'ar'
                      ? 'يرجى العلم أن منتجاتنا قد تحتوي على أو تكون محضّرة باستخدام المكونات التالية:'
                      : 'Please note that our products may contain or be prepared with the following ingredients:'}
                  </p>
                </div>
              </div>

              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-xs sm:text-sm text-[#111113]">
                {OFFICIAL_ALLERGEN_LIST.map((item) => (
                  <li key={item.en} className="flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#111113] shrink-0" aria-hidden="true" />
                    <span className="font-medium">
                      {lang === 'ar' ? `${item.ar} (${item.en})` : `${item.en} (${item.ar})`}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="pt-3 border-t border-[#F0F0F2] space-y-1 text-xs sm:text-sm text-[#5C5C62] leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? 'قد تحتوي بعض المنتجات على آثار من مسببات الحساسية نتيجة التحضير في بيئة مشتركة. يرجى إبلاغنا مسبقاً في حال وجود أي حساسية غذائية قبل الطلب.'
                    : 'Some items may contain traces of allergens due to preparation in a shared kitchen environment. Please inform our cashier in advance of any food allergies before ordering.'}
                </p>
                <p className="font-semibold text-[#111113] pt-0.5" dir="ltr">
                  Your safety matters to us!
                </p>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Clean Minimal Menu Footnote */}
      <div
        className={`py-5 text-center text-xs text-[#71717A] border-t border-[#ECECEE] bg-white ${
          orderingEnabled && (cartItemCount > 0 || activeReceipt) ? 'pb-24' : ''
        }`}
      >
        {t(lang, 'brandFull')} ·{' '}
        {lang === 'ar'
          ? 'اطلب إلكترونياً واستلم من الشباك · جميع الأسعار بالريال السعودي'
          : 'Order online for truck pickup · All prices in SAR'}
      </div>

      {/* Subtle Added Toast */}
      {addedToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 bg-[#111113] text-white text-xs font-semibold rounded-lg shadow-lg flex items-center gap-2 pointer-events-none">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>
            {lang === 'ar' ? `تمت إضافة ${addedToast}` : `Added ${addedToast}`}
          </span>
        </div>
      )}

      {/* Compact Sticky Bottom Order Bar (<= 15% mobile viewport cap) */}
      {orderingEnabled && cartItemCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E6E6E8] px-4 py-2.5">
          <div className="max-w-5xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full h-12 px-4 sm:px-5 bg-[#111113] hover:bg-[#27272A] text-white rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span className="text-sm font-bold whitespace-nowrap">
                  {lang === 'ar' ? 'مراجعة وإرسال الطلب' : 'Review & Submit Order'}
                </span>
                <span className="text-xs text-white/75 tabular-nums whitespace-nowrap">
                  ({cartItemCount})
                </span>
              </div>
              <span className="font-mono-num text-sm sm:text-base font-bold whitespace-nowrap shrink-0">
                {cartTotal} {currencyLabel}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Active Order Tracking Bar (when cart is empty and customer has a live submitted order) */}
      {orderingEnabled && cartItemCount === 0 && activeReceipt && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E6E6E8] px-4 py-2.5">
          <div className="max-w-5xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className={`w-full h-12 px-4 sm:px-5 text-white rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                activeReceipt.order.status === 'ready'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-[#111113] hover:bg-[#27272A]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {activeReceipt.order.status === 'ready' ? (
                  <BellRing className="w-4 h-4 shrink-0 animate-bounce" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0" />
                )}
                <span className="text-sm font-bold whitespace-nowrap">
                  {lang === 'ar'
                    ? `طلبك #${activeReceipt.order.orderNumber}`
                    : `Order #${activeReceipt.order.orderNumber}`}
                </span>
              </div>
              <span className="text-xs sm:text-sm font-semibold text-white/95 whitespace-nowrap shrink-0">
                {activeReceipt.order.status === 'ready'
                  ? lang === 'ar'
                    ? 'جاهز للاستلام الآن!'
                    : 'Ready for Pickup Now!'
                  : activeReceipt.order.status === 'preparing'
                  ? lang === 'ar'
                    ? 'جاري التحضير...'
                    : 'Preparing...'
                  : activeReceipt.order.status === 'completed'
                  ? lang === 'ar'
                    ? 'تم التسليم'
                    : 'Picked Up'
                  : activeReceipt.order.status === 'cancelled'
                  ? lang === 'ar'
                    ? 'ملغي'
                    : 'Cancelled'
                  : lang === 'ar'
                  ? 'البيجر الذكي مفعّل · عرض الإيصال'
                  : 'Buzzer Active · View Receipt'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Smart Buzzer Full-Attention Ready Alert Modal */}
      {orderingEnabled && readyAlertOpen && activeReceipt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'طلبك جاهز للاستلام' : 'Your order is ready'}
        >
          <div className="w-full max-w-md bg-emerald-600 text-white rounded-3xl p-6 sm:p-8 text-center shadow-2xl border-2 border-emerald-300/60 space-y-5">
            <div className="flex justify-center">
              <div className="w-20 h-20 rounded-full bg-white/15 flex items-center justify-center ring-8 ring-white/20 animate-pulse">
                <BellRing className="w-10 h-10 text-white animate-bounce" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                {lang === 'ar' ? 'قيشا بايتز · البيجر الذكي' : "GEESHA'S BITE · SMART BUZZER"}
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {lang === 'ar' ? 'طلبك جاهز للاستلام!' : 'Your Order is Ready!'}
              </h2>
              <p className="text-sm text-emerald-50">
                {lang === 'ar'
                  ? `تفضّل يا ${activeReceipt.order.customerName} إلى شباك الاستلام`
                  : `${activeReceipt.order.customerName}, please head to the pickup window`}
              </p>
            </div>

            <div className="bg-white text-[#111113] rounded-2xl py-4 px-5 shadow-inner">
              <div className="text-[11px] font-semibold text-[#5C5C62]">
                {lang === 'ar' ? 'رقم طلبك' : 'Order Number'}
              </div>
              <div className="font-mono-num text-5xl font-extrabold tracking-tight text-emerald-700 mt-1">
                #{activeReceipt.order.orderNumber}
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handleDismissReadyAlert}
                className="w-full py-3.5 px-5 bg-white text-emerald-800 hover:bg-emerald-50 text-sm sm:text-base font-extrabold rounded-xl transition-colors cursor-pointer"
              >
                {lang === 'ar' ? 'إيقاف التنبيه · متجه للاستلام' : 'Stop Alert · Going to Pickup'}
              </button>
              <button
                type="button"
                onClick={() => {
                  unlockAudioAlerts();
                  triggerCustomerReadyPulse();
                }}
                className="w-full py-2.5 px-4 bg-emerald-700/70 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إعادة صوت واهتزاز التنبيه' : 'Replay Sound & Vibration'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Product Customization & Add-to-Order Modal */}
      <ProductDetailModal
        product={selectedProduct}
        category={categories.find((c) => c.id === selectedProduct?.categoryId)}
        modifiers={modifiers}
        defaultToppingPrice={defaultToppingPrice}
        lang={lang}
        orderingEnabled={orderingEnabled}
        onAddToCart={handleAddToCart}
        onClose={() => setSelectedProduct(null)}
      />

      {/* Slide-Over Cart, Checkout & Live Receipt Drawer */}
      {orderingEnabled && (
        <OrderCartDrawer
          open={cartOpen}
          lang={lang}
          cart={cart}
          activeReceipt={activeReceipt}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOrderSubmitted={(receipt) => {
            alertedReadyOrderIdRef.current = null;
            setActiveReceipt(receipt);
          }}
          onReceiptStatusUpdated={handleReceiptStatusUpdated}
          onStartNewOrder={() => {
            stopCustomerReadyAlarm();
            setReadyAlertOpen(false);
            alertedReadyOrderIdRef.current = null;
            setActiveReceipt(null);
            setCartOpen(false);
          }}
        />
      )}
    </div>
  );
}

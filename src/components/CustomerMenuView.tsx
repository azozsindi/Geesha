import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BellRing,
  Check,
  Clock,
  ExternalLink,
  Eye,
  Gift,
  LogIn,
  LogOut,
  MapPin,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  type AppView,
  type CartItem,
  type Language,
  type LoyaltyMemberProfile,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type MenuSettings,
  type OrderStatus,
  type SubmittedOrderReceipt,
} from '../types/menu';
import { t } from '../i18n/translations';
import {
  ALL_SIGNATURE_COMBO_URLS,
  DEFAULT_PRODUCT_IMAGES,
  OFFICIAL_ALLERGEN_LIST,
  PRODUCT_ALLERGENS_META,
  SAUCE_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
  resolveSignatureComboImage,
} from '../catalog/defaultMenu';
import {
  bindAutoAudioUnlock,
  startCustomerReadyAlarm,
  stopCustomerReadyAlarm,
} from '../lib/alertSound';
import { BrandLogo } from './BrandLogo';
import { ProductImage } from './ProductImage';
import { ProductDetailModal } from './ProductDetailModal';
import { OrderCartDrawer } from './OrderCartDrawer';
import { LoyaltyAuthModal } from './LoyaltyAuthModal';
import { PWAInstallButton } from './PWAInstallButton';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { fetchOrderTrackingStatus } from '../lib/orderService';
import { fetchMyLoyaltyProfile, logoutLoyalty } from '../lib/loyaltyClient';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';
import {
  buildWhatsAppUrl,
  formatCategoryName,
  formatDisplayName,
  formatFoodSizeLabel,
  formatMenuDescription,
  formatProductPortion,
  isPlaceholderLocation,
  maskSaudiPhone,
} from '../lib/formatters';

interface CustomerMenuViewProps {
  mode: 'home' | 'qr' | 'preview';
  lang: Language;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  storeSettings?: MenuSettings;
  loading: boolean;
  onToggleLanguage: () => void;
  onNavigate?: (view: AppView) => void;
  onExitPreview?: () => void;
}

function formatTabLabel(label: string, lang: Language): string {
  const cleaned = label
    .replace(/\s*[–—\-·|]\s*~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
    .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
    .replace(/\s+~?\d+\s*(?:مل|ml)(?=\s|$)/gi, '')
    .trim();
  return formatCategoryName(cleaned, lang);
}

function stripSizeParens(label: string): string {
  return label.replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '').trim();
}

const ACTIVE_RECEIPT_KEY = 'geesha_active_receipt_v1';
const CART_STORAGE_KEY = 'geesha_cart_v1';
const RECEIPT_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours

function readStoredCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.cartKey === 'string' &&
        typeof item.itemId === 'string' &&
        typeof item.nameAr === 'string' &&
        typeof item.nameEn === 'string' &&
        typeof item.unitPrice === 'number' &&
        Number.isFinite(item.unitPrice) &&
        typeof item.quantity === 'number' &&
        Number.isInteger(item.quantity) &&
        item.quantity >= 1 &&
        item.quantity <= 20
    );
  } catch {
    return [];
  }
}

function readStoredReceipt(): SubmittedOrderReceipt | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(ACTIVE_RECEIPT_KEY) ||
      window.sessionStorage.getItem(ACTIVE_RECEIPT_KEY);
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
      const createdMs = Date.parse(parsed.order.createdAt || '');
      if (!Number.isNaN(createdMs) && Date.now() - createdMs > RECEIPT_MAX_AGE_MS) {
        window.localStorage.removeItem(ACTIVE_RECEIPT_KEY);
        window.sessionStorage.removeItem(ACTIVE_RECEIPT_KEY);
        return null;
      }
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
  storeSettings,
  loading,
  onToggleLanguage,
  onExitPreview,
}: CustomerMenuViewProps) {
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<MenuProduct | null>(null);
  const [cart, setCart] = useState<CartItem[]>(() => (mode === 'preview' ? [] : readStoredCart()));
  const [cartOpen, setCartOpen] = useState(false);
  const [cartDrawerMode, setCartDrawerMode] = useState<'cart' | 'receipt'>('cart');
  const [activeReceipt, setActiveReceipt] = useState<SubmittedOrderReceipt | null>(() =>
    mode === 'preview' ? null : readStoredReceipt()
  );
  const [readyAlertOpen, setReadyAlertOpen] = useState(false);
  const [addedToast, setAddedToast] = useState<string | null>(null);
  const [sigPreviewCupId, setSigPreviewCupId] = useState<string>('');
  const [sigPreviewBowlId, setSigPreviewBowlId] = useState<string>('');
  const [loyaltyMember, setLoyaltyMember] = useState<LoyaltyMemberProfile | null>(null);
  const [loyaltyAuthOpen, setLoyaltyAuthOpen] = useState(false);
  const alertedReadyOrderIdRef = useRef<string | null>(null);

  // Preload the 9 Signature Cup combo photos so switching drink or bowl is instantaneous
  useEffect(() => {
    if (typeof window === 'undefined') return;
    ALL_SIGNATURE_COMBO_URLS.forEach((url) => {
      const img = new window.Image();
      img.src = url;
    });
  }, []);

  const headerRef = useRef<HTMLElement | null>(null);
  const categoryBarRef = useRef<HTMLElement | null>(null);
  const menuMainRef = useRef<HTMLElement | null>(null);

  const orderingEnabled = mode !== 'preview';

  const handleDismissReadyAlert = useCallback(() => {
    stopCustomerReadyAlarm();
    setReadyAlertOpen(false);
  }, []);

  useBodyScrollLock(orderingEnabled && readyAlertOpen && Boolean(activeReceipt));
  useEscapeKey(orderingEnabled && readyAlertOpen && Boolean(activeReceipt), handleDismissReadyAlert);

  // Unlock browser audio on first customer interaction so Smart Buzzer can chime later
  useEffect(() => {
    if (!orderingEnabled) return;
    return bindAutoAudioUnlock();
  }, [orderingEnabled]);

  // Restore customer loyalty session if previously signed in via HttpOnly cookie
  useEffect(() => {
    if (!orderingEnabled) return;
    let active = true;
    void fetchMyLoyaltyProfile().then((member) => {
      if (active) setLoyaltyMember(member);
    });
    return () => {
      active = false;
    };
  }, [orderingEnabled]);

  // Refresh loyalty stamps automatically once an active order completes or is cancelled
  useEffect(() => {
    if (!orderingEnabled || !loyaltyMember || !activeReceipt) return;
    const status = activeReceipt.order.status;
    if (status === 'completed' || status === 'cancelled') {
      void fetchMyLoyaltyProfile().then((member) => {
        if (member) setLoyaltyMember(member);
      });
    }
  }, [activeReceipt?.order.status, loyaltyMember?.phone, orderingEnabled]);

  const handleLoyaltyLogout = useCallback(async () => {
    await logoutLoyalty();
    setLoyaltyMember(null);
  }, []);

  // Persist shopping cart in localStorage so refreshing or opening a new tab never loses items
  useEffect(() => {
    if (!orderingEnabled) return;
    try {
      if (cart.length > 0) {
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      } else {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }, [cart, orderingEnabled]);

  // Sync cart and active receipt across open browser tabs
  useEffect(() => {
    if (!orderingEnabled) return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key === CART_STORAGE_KEY) {
        setCart(readStoredCart());
      } else if (event.key === ACTIVE_RECEIPT_KEY) {
        setActiveReceipt(readStoredReceipt());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [orderingEnabled]);

  // Auto-open receipt drawer if customer launched from a Web Push notification (/?track=1)
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('track') === '1') {
      setCartDrawerMode('receipt');
      setCartOpen(true);
      params.delete('track');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [orderingEnabled, activeReceipt]);

  // Persist active non-terminal receipt in localStorage so it survives closing & reopening the browser
  useEffect(() => {
    if (!orderingEnabled) return;
    try {
      if (
        activeReceipt &&
        activeReceipt.order.status !== 'completed' &&
        activeReceipt.order.status !== 'cancelled'
      ) {
        const serialized = JSON.stringify(activeReceipt);
        window.localStorage.setItem(ACTIVE_RECEIPT_KEY, serialized);
        window.sessionStorage.setItem(ACTIVE_RECEIPT_KEY, serialized);
      } else {
        window.localStorage.removeItem(ACTIVE_RECEIPT_KEY);
        window.sessionStorage.removeItem(ACTIVE_RECEIPT_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
  }, [activeReceipt, orderingEnabled]);

  // Immediately verify restored order status on mount & when customer taps a push notification
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) return;
    const status = activeReceipt.order.status;
    if (status === 'completed' || status === 'cancelled') return;

    let cancelled = false;
    const syncNow = () => {
      void fetchOrderTrackingStatus(activeReceipt.order.id, activeReceipt.trackingToken)
        .then((res) => {
          if (!cancelled && res.status !== activeReceipt.order.status) {
            setActiveReceipt((prev) =>
              prev ? { ...prev, order: { ...prev.order, status: res.status } } : prev
            );
          }
        })
        .catch(() => {});
    };

    syncNow();

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data && data.type === 'GEESHA_OPEN_ORDER') {
        setCartDrawerMode('receipt');
        setCartOpen(true);
        syncNow();
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    return () => {
      cancelled = true;
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [activeReceipt?.order.id, activeReceipt?.order.status, activeReceipt?.trackingToken, orderingEnabled]);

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

  const handleSelectCategory = useCallback((catId: string) => {
    setActiveCategoryId(catId);
    window.requestAnimationFrame(() => {
      if (!menuMainRef.current) return;
      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 64;
      const barStyle = categoryBarRef.current
        ? window.getComputedStyle(categoryBarRef.current).position
        : '';
      const barHeight =
        barStyle === 'sticky'
          ? categoryBarRef.current?.getBoundingClientRect().height ?? 0
          : 0;
      const offset = headerHeight + barHeight + 12;
      const targetTop = Math.max(
        0,
        menuMainRef.current.getBoundingClientRect().top + window.scrollY - offset
      );
      if (window.scrollY > targetTop + 8) {
        window.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    });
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
          ? formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang)
          : size === 'small'
          ? formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang)
          : formatProductPortion(product, lang) || undefined;
      const cartKey = `product|${product.id}|${size}|||`;
      handleAddToCart({
        cartKey,
        kind: 'product',
        itemId: product.id,
        nameAr: formatDisplayName(product.nameAr),
        nameEn: formatDisplayName(product.nameEn),
        size,
        sizeLabel,
        unitPrice,
        quantity: 1,
      });
    },
    [handleAddToCart, lang, orderingEnabled]
  );

  const handleQuickAddSauce = useCallback(
    (sauce: MenuModifier) => {
      if (!orderingEnabled) return;
      const price = sauce.price ?? defaultToppingPrice;
      const cleanAr = formatDisplayName(stripSizeParens(sauce.nameAr));
      const cleanEn = formatDisplayName(stripSizeParens(sauce.nameEn));
      const cartKey = `sauce|${sauce.id}`;
      handleAddToCart({
        cartKey,
        kind: 'sauce',
        itemId: sauce.id,
        nameAr: cleanAr,
        nameEn: cleanEn,
        size: 'standard',
        sizeLabel: `60 ${t(lang, 'ml')}`,
        unitPrice: price,
        quantity: 1,
      });
    },
    [defaultToppingPrice, handleAddToCart, lang, orderingEnabled]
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

  // Show categories that have at least 1 approved visible product, plus Sauce Cups & Daily Special
  const activeMenuCategories = useMemo(() => {
    return visibleCategories.filter((cat) => {
      if (cat.id === 'cat_toppings' || cat.id === 'cat_daily_special') return true;
      return approvedVisibleProducts.some((p) => p.categoryId === cat.id);
    });
  }, [visibleCategories, approvedVisibleProducts]);

  const isSearching = searchQuery.trim().length > 0;

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvedVisibleProducts.filter((p) => {
      // When searching, search across ALL categories even if a category tab is active
      if (!q && activeCategoryId !== 'all' && p.categoryId !== activeCategoryId) return false;
      if (!q) return true;
      const normAr = formatDisplayName(p.nameAr).toLowerCase();
      const normEn = formatDisplayName(p.nameEn).toLowerCase();
      const linkedMatches = modifiers.some(
        (m) =>
          m.active &&
          m.isApproved &&
          m.productIds.includes(p.id) &&
          (formatDisplayName(m.nameAr).toLowerCase().includes(q) ||
            formatDisplayName(m.nameEn).toLowerCase().includes(q))
      );
      return (
        normAr.includes(q) ||
        normEn.includes(q) ||
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.descriptionAr.toLowerCase().includes(q) ||
        p.descriptionEn.toLowerCase().includes(q) ||
        linkedMatches
      );
    });
  }, [approvedVisibleProducts, activeCategoryId, searchQuery, modifiers]);

  const filteredSauces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return approvedToppings;
    return approvedToppings.filter((m) => {
      const meta = SAUCE_INGREDIENTS_META[m.id];
      const normAr = formatDisplayName(m.nameAr).toLowerCase();
      const normEn = formatDisplayName(m.nameEn).toLowerCase();
      return (
        normAr.includes(q) ||
        normEn.includes(q) ||
        m.nameAr.toLowerCase().includes(q) ||
        m.nameEn.toLowerCase().includes(q) ||
        (meta?.ar.toLowerCase().includes(q) ?? false) ||
        (meta?.en.toLowerCase().includes(q) ?? false)
      );
    });
  }, [approvedToppings, searchQuery]);

  const categoriesToRender = useMemo(() => {
    if (isSearching || activeCategoryId === 'all') return activeMenuCategories;
    return activeMenuCategories.filter((c) => c.id === activeCategoryId);
  }, [activeMenuCategories, activeCategoryId, isSearching]);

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

  // Contact, location, hours & social settings (hide generic placeholders & empty fields)
  const contactPhone = storeSettings?.contactPhone?.trim() || '';
  const whatsappRaw = storeSettings?.whatsappNumber?.trim() || contactPhone;
  const whatsappHref = whatsappRaw
    ? buildWhatsAppUrl(
        whatsappRaw,
        lang === 'ar'
          ? 'مرحباً قيشا بايتز، لدي استفسار بخصوص المنيو / الطلب.'
          : "Hello Geesha's Bite, I have a question about the menu / order."
      )
    : '';
  const rawLocation =
    lang === 'ar' ? storeSettings?.locationAr?.trim() || '' : storeSettings?.locationEn?.trim() || '';
  const locationText = isPlaceholderLocation(rawLocation) ? '' : rawLocation;
  const mapsUrl = storeSettings?.mapsUrl?.trim() || '';
  const workingHoursText =
    lang === 'ar'
      ? storeSettings?.workingHoursAr?.trim() || ''
      : storeSettings?.workingHoursEn?.trim() || '';
  const instagramHandle = storeSettings?.instagramHandle?.trim() || '';
  const tiktokHandle = storeSettings?.tiktokHandle?.trim() || '';
  const snapchatHandle = storeSettings?.snapchatHandle?.trim() || '';
  const hasSocialLinks = Boolean(instagramHandle || tiktokHandle || snapchatHandle);
  const hasLocationCard = Boolean(locationText || mapsUrl);
  const hasHoursCard = Boolean(workingHoursText);
  const hasContactCard = Boolean(contactPhone || whatsappHref);
  const infoCardCount = Number(hasLocationCard) + Number(hasHoursCard) + Number(hasContactCard);
  const hasAnyContactInfo = infoCardCount > 0 || hasSocialLinks;

  const hasBothBottomBars = orderingEnabled && cartItemCount > 0 && Boolean(activeReceipt);
  const hasAnyBottomBar = orderingEnabled && (cartItemCount > 0 || Boolean(activeReceipt));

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
      <header ref={headerRef} className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo lang={lang} heightClass="h-9 sm:h-10" className="shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-sm sm:text-base font-bold text-[#111113] truncate">
                {t(lang, 'brandFull')}
              </div>
              <div className="text-[11px] sm:text-xs text-[#71717A] truncate">
                {lang === 'ar' ? 'قائمة الطعام الإلكترونية' : 'Digital Menu'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {orderingEnabled && <PWAInstallButton lang={lang} />}
            <button
              type="button"
              onClick={onToggleLanguage}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'switchLang')}
            </button>
          </div>
        </div>
      </header>

      {/* Menu Title + Quick Search + Category Bar */}
      <section ref={categoryBarRef} className="bg-white border-b border-[#E6E6E8] md:sticky md:top-16 z-20">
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
              onClick={() => handleSelectCategory('all')}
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
              const cleanTabLabel = formatTabLabel(
                lang === 'ar' ? cat.nameAr : cat.nameEn,
                lang
              );
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectCategory(cat.id)}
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

      {/* Main Digital QR Menu Content */}
      <main
        ref={menuMainRef}
        className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-10"
      >
        {loading ? (
          <div className="space-y-8" aria-busy="true">
            {/* Signature Cup Hero Skeleton (Fixed height to prevent CLS) */}
            <div className="bg-white border border-[#E6E6E8] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[300px] animate-pulse">
              <div className="md:col-span-5 bg-[#EEEEF0] min-h-[260px] md:min-h-[300px]" />
              <div className="md:col-span-7 p-6 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="h-6 w-40 bg-[#EEEEF0] rounded" />
                  <div className="h-4 w-56 bg-[#EEEEF0] rounded" />
                  <div className="flex gap-2 pt-2">
                    <div className="h-8 w-20 bg-[#EEEEF0] rounded-lg" />
                    <div className="h-8 w-24 bg-[#EEEEF0] rounded-lg" />
                    <div className="h-8 w-24 bg-[#EEEEF0] rounded-lg" />
                  </div>
                </div>
                <div className="h-10 w-36 bg-[#EEEEF0] rounded-lg self-end" />
              </div>
            </div>

            {/* Standard Cards Grid Skeleton (Fixed min-height to reduce layout shift) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#E6E6E8] rounded-2xl overflow-hidden animate-pulse min-h-[385px] flex flex-col"
                >
                  <div className="aspect-[4/3] w-full bg-[#EEEEF0] shrink-0" />
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="h-5 w-32 bg-[#EEEEF0] rounded" />
                      <div className="h-3.5 w-full bg-[#EEEEF0] rounded" />
                      <div className="h-3.5 w-3/4 bg-[#EEEEF0] rounded" />
                    </div>
                    <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between">
                      <div className="h-6 w-16 bg-[#EEEEF0] rounded" />
                      <div className="h-9 w-24 bg-[#EEEEF0] rounded-lg" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Optional Signature Cup Loyalty Banner / 5+1 Stamp Card (Zero login wall) */}
            {orderingEnabled && (
              <section
                aria-label={lang === 'ar' ? 'نظام ولاء كوب قيشا' : 'Signature Cup Loyalty'}
                className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                  loyaltyMember && loyaltyMember.freeCupsAvailable > 0
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : 'bg-white border-[#E6E6E8]'
                }`}
              >
                {loyaltyMember ? (
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            loyaltyMember.freeCupsAvailable > 0
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#111113] text-white'
                          }`}
                        >
                          {loyaltyMember.freeCupsAvailable > 0 ? (
                            <Gift className="w-5 h-5" />
                          ) : (
                            <Award className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#111113] flex items-center flex-wrap gap-1.5">
                            <span>
                              {lang === 'ar'
                                ? `أهلاً ${loyaltyMember.name || 'بك'} في نظام ولاء كوب قيشا`
                                : `Welcome${loyaltyMember.name ? `, ${loyaltyMember.name}` : ''} · Signature Cup Loyalty`}
                            </span>
                            <bdi
                              dir="ltr"
                              className="font-mono-num text-[11px] font-semibold text-[#5C5C62] bg-[#F4F4F5] px-2 py-0.5 rounded-md"
                            >
                              {maskSaudiPhone(loyaltyMember.phone)}
                            </bdi>
                          </div>
                          <p className="text-xs text-[#5C5C62] mt-0.5">
                            {lang === 'ar'
                              ? 'الأختام على كوب قيشا فقط · كل 5 أكواب، الكوب السادس مجاناً'
                              : 'Stamps on Signature Cup only · Buy 5 cups, get the 6th FREE'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleLoyaltyLogout()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#5C5C62] hover:text-[#111113] bg-[#FAFAFA] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer shrink-0"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تسجيل خروج' : 'Sign Out'}</span>
                      </button>
                    </div>

                    {/* Visual 5 Stamps + 6th Free Slot */}
                    <div className="grid grid-cols-6 gap-2">
                      {Array.from({ length: 5 }).map((_, idx) => {
                        const earned = idx < loyaltyMember.stamps;
                        return (
                          <div
                            key={idx}
                            className={`rounded-xl py-2.5 px-1 border text-center flex flex-col items-center justify-center gap-1 ${
                              earned
                                ? 'bg-[#111113] text-white border-[#111113]'
                                : 'bg-[#FAFAFA] text-[#71717A] border-dashed border-[#D4D4D8]'
                            }`}
                          >
                            {earned ? (
                              <Check className="w-4 h-4" />
                            ) : (
                              <bdi dir="ltr" className="font-mono-num text-xs font-bold">
                                {idx + 1}
                              </bdi>
                            )}
                            <span className="text-[10px] font-semibold leading-none">
                              {lang === 'ar' ? 'كوب' : 'Cup'}
                            </span>
                          </div>
                        );
                      })}
                      <div
                        className={`rounded-xl py-2.5 px-1 border text-center flex flex-col items-center justify-center gap-1 ${
                          loyaltyMember.freeCupsAvailable > 0
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-[#FAFAFA] text-[#111113] border-[#111113]/30'
                        }`}
                      >
                        <Gift className="w-4 h-4" />
                        <span className="text-[10px] font-bold leading-none">
                          {lang === 'ar' ? '6 مجاني' : '6th Free'}
                        </span>
                      </div>
                    </div>

                    {loyaltyMember.freeCupsAvailable > 0 ? (
                      <div className="rounded-xl bg-emerald-600 text-white px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          {lang === 'ar'
                            ? loyaltyMember.freeCupsAvailable === 1
                              ? 'مبروك! لديك كوب قيشا مجاني جاهز للاستخدام — أضف كوب قيشا للسلة وفعّل المكافأة عند الطلب.'
                              : `مبروك! لديك ${loyaltyMember.freeCupsAvailable} أكواب قيشا مجانية — أضف كوب قيشا للسلة لاستخدام مكافأتك.`
                            : loyaltyMember.freeCupsAvailable === 1
                            ? 'Congrats! You have 1 FREE Signature Cup — add a Signature Cup to your cart to redeem it.'
                            : `Congrats! You have ${loyaltyMember.freeCupsAvailable} FREE Signature Cups ready to redeem!`}
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-[#5C5C62] flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          {lang === 'ar'
                            ? `رصيدك الحالي: ${loyaltyMember.stamps} من 5 أختام · باقي ${
                                5 - loyaltyMember.stamps
                              } ${
                                5 - loyaltyMember.stamps === 1 ? 'كوب قيشا' : 'أكواب قيشا'
                              } للكوب السادس المجاني.`
                            : `Progress: ${loyaltyMember.stamps}/5 stamps · ${
                                5 - loyaltyMember.stamps
                              } more Signature ${
                                5 - loyaltyMember.stamps === 1 ? 'Cup' : 'Cups'
                              } until your free 6th cup.`}
                        </span>
                        <span className="text-[11px] text-[#71717A]">
                          {lang === 'ar'
                            ? 'تُضاف الأختام تلقائياً عند تأكيد تسليم الطلب'
                            : 'Stamps credited automatically when pickup is confirmed'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#111113] text-white flex items-center justify-center shrink-0">
                        <Award className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#111113]">
                          {lang === 'ar'
                            ? 'للتسجيل في نظام الولاء يرجى تسجيل الدخول'
                            : 'Sign in to join our Loyalty Program'}
                        </div>
                        <p className="text-xs text-[#5C5C62] mt-0.5 leading-relaxed">
                          {lang === 'ar'
                            ? 'الأختام على كوب قيشا فقط: كل 5 أكواب قيشا، الكوب السادس مجاناً.'
                            : 'Stamps on Signature Cup only: collect 5 cups and get the 6th cup FREE.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setLoyaltyAuthOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تسجيل الدخول للولاء' : 'Loyalty Sign In'}</span>
                    </button>
                  </div>
                )}
              </section>
            )}

            {categoriesToRender.map((category) => {
              // 1. SAUCE CUPS SECTION — 10 Separate Individual Cards (60 ml · 3 SAR)
              if (category.id === 'cat_toppings') {
                const catTitle = formatTabLabel(
                  lang === 'ar' ? category.nameAr : category.nameEn,
                  lang
                );
                const catSub = formatMenuDescription(
                  lang === 'ar' ? category.subtitleAr : category.subtitleEn,
                  lang,
                  category.id
                );

                if (searchQuery.trim() && filteredSauces.length === 0) {
                  return null;
                }

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-3 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="font-mono-num text-sm font-bold text-[#111113] shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <bdi dir="ltr">60</bdi>
                          <span>{t(lang, 'ml')}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <bdi dir="ltr">{defaultToppingPrice}</bdi>
                          <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                        </span>
                      </span>
                    </div>

                    {filteredSauces.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {filteredSauces.map((sauce) => {
                          const meta = SAUCE_INGREDIENTS_META[sauce.id];
                          const sauceAllergen = SAUCE_ALLERGENS_META[sauce.id];
                          const primary = formatDisplayName(
                            stripSizeParens(lang === 'ar' ? sauce.nameAr : sauce.nameEn)
                          );

                          return (
                            <article
                              key={sauce.id}
                              className="bg-white border border-[#E6E6E8] rounded-xl p-4 flex flex-col justify-between gap-3"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="text-base font-bold text-[#111113] leading-snug min-w-0">
                                    {primary}
                                  </h3>
                                  <span className="font-mono-num text-[11px] text-[#71717A] whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                                    <bdi dir="ltr">60</bdi>
                                    <span>{t(lang, 'ml')}</span>
                                  </span>
                                </div>

                                {meta && (
                                  <p className="text-xs text-[#5C5C62] mt-2 leading-relaxed">
                                    {lang === 'ar' ? meta.ar : meta.en}
                                  </p>
                                )}

                                {sauceAllergen && (
                                  <div className="mt-2 flex items-start gap-1.5 text-[11px] text-[#5C5C62]">
                                    <AlertCircle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                                    <span>
                                      <strong className="text-[#111113] font-semibold me-1">
                                        {lang === 'ar' ? 'الحساسية:' : 'Allergens:'}
                                      </strong>{' '}
                                      <span>{lang === 'ar' ? sauceAllergen.ar : sauceAllergen.en}</span>
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                <span className="font-mono-num text-base font-bold text-[#111113] inline-flex items-center gap-1">
                                  <bdi dir="ltr">{sauce.price ?? defaultToppingPrice}</bdi>
                                  <SaudiRiyalSymbol className="h-[0.82em] w-auto text-[#5C5C62]" />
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
              const catTitle = formatTabLabel(
                lang === 'ar' ? category.nameAr : category.nameEn,
                lang
              );
              const catSub = formatMenuDescription(
                lang === 'ar' ? category.subtitleAr : category.subtitleEn,
                lang,
                category.id
              );

              if (catProducts.length === 0) {
                if (
                  category.id === 'cat_daily_special' &&
                  !isSearching &&
                  activeCategoryId === 'cat_daily_special'
                ) {
                  return (
                    <section key={category.id} className="space-y-4">
                      <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                        <div>
                          <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                          {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                        </div>
                      </div>
                      <div className="bg-white border border-[#E6E6E8] rounded-2xl p-6 sm:p-8 text-center space-y-2">
                        <p className="text-sm sm:text-base font-bold text-[#111113]">
                          {lang === 'ar'
                            ? 'ترقّبوا طبخة قيشا اليوم'
                            : 'Stay tuned for Geesha’s Daily Special'}
                        </p>
                        <p className="text-xs sm:text-sm text-[#5C5C62] max-w-md mx-auto leading-relaxed">
                          {lang === 'ar'
                            ? 'يُحدّث هذا القسم يومياً بطبق خاص محضّر طازجاً بكمية محدودة — يُعرض طبق اليوم هنا فور تجهيزه أو يمكنك السؤال عند الشباك.'
                            : 'This section is updated daily with a freshly prepared limited-quantity dish — today’s dish will appear here once ready, or ask at the window.'}
                        </p>
                      </div>
                    </section>
                  );
                }
                return null;
              }

              // 2. SIGNATURE CUP SECTION — Featured Official Photo + Live Interactive Choice Preview (24 SAR)
              if (category.id === 'cat_signature' && catProducts.length === 1) {
                const sig = catProducts[0];
                const sigPhoto = resolveProductPhoto(sig);
                const sigTitle = formatDisplayName(lang === 'ar' ? sig.nameAr : sig.nameEn);
                const sigAllergen = PRODUCT_ALLERGENS_META[sig.id];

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

                const activePreviewCup =
                  sigCups.find((c) => c.id === sigPreviewCupId) ?? sigCups[0] ?? null;
                const activePreviewBowl =
                  sigBowls.find((b) => b.id === sigPreviewBowlId) ?? sigBowls[0] ?? null;
                const activeCardPhotoSrc = resolveSignatureComboImage(
                  activePreviewCup,
                  activePreviewBowl,
                  sigPhoto.src
                );
                const comboCaption = [
                  activePreviewCup
                    ? formatDisplayName(
                        lang === 'ar' ? activePreviewCup.nameAr : activePreviewCup.nameEn
                      )
                    : '',
                  activePreviewBowl
                    ? formatDisplayName(
                        lang === 'ar' ? activePreviewBowl.nameAr : activePreviewBowl.nameEn
                      )
                    : '',
                ]
                  .filter(Boolean)
                  .join(' + ');

                return (
                  <section key={category.id} className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                      </div>
                      {sig.price !== null && (
                        <span className="font-mono-num text-base font-bold text-[#111113] shrink-0 inline-flex items-center gap-1">
                          <bdi dir="ltr">{sig.price}</bdi>
                          <SaudiRiyalSymbol className="h-[0.85em] w-auto" />
                        </span>
                      )}
                    </div>

                    <article
                      onClick={() => setSelectedProduct(sig)}
                      className={`group bg-white border-2 border-[#111113] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 transition-colors cursor-pointer ${
                        !sig.available ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="md:col-span-5 bg-[#F4F4F5] flex flex-col items-center justify-center gap-3 p-4 relative">
                        <div className="w-full flex items-center justify-center">
                          <img
                            src={activeCardPhotoSrc}
                            alt={comboCaption ? `${sigTitle} — ${comboCaption}` : sigTitle}
                            referrerPolicy="no-referrer"
                            className="h-[270px] sm:h-[290px] md:h-[310px] w-auto max-w-full object-contain rounded-xl transition-opacity duration-150"
                          />
                        </div>
                        {comboCaption && (
                          <div className="w-full flex items-center justify-center">
                            <span className="px-3 py-1.5 rounded-lg bg-[#111113] text-white text-[11px] font-semibold truncate max-w-full">
                              {comboCaption}
                            </span>
                          </div>
                        )}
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
                            </div>
                            {sig.price !== null && (
                              <div className="px-3.5 py-2 bg-[#111113] text-white rounded-xl font-mono-num text-xl font-bold shrink-0 leading-none inline-flex items-center gap-1.5">
                                <bdi dir="ltr">{sig.price}</bdi>
                                <SaudiRiyalSymbol className="h-[0.75em] w-auto text-white/90" />
                              </div>
                            )}
                          </div>

                          <div className="text-xs sm:text-sm font-medium text-[#111113] tabular-nums flex items-center flex-wrap gap-1.5">
                            <span className="inline-flex items-center gap-1">
                              <span>{lang === 'ar' ? 'كوب' : 'Cup'}</span>
                              <bdi dir="ltr" className="font-mono-num">
                                700
                              </bdi>
                              <span>{t(lang, 'ml')}</span>
                            </span>
                            <span aria-hidden="true" className="text-[#A1A1AA]">
                              +
                            </span>
                            <span>{lang === 'ar' ? 'صحن' : 'Bowl'}</span>
                          </div>

                          {/* Interactive Drink & Bowl Combo Selectors */}
                          <div className="pt-2.5 border-t border-[#F0F0F2] space-y-2.5 text-xs">
                            <div className="space-y-1.5">
                              <div className="font-semibold text-[#111113]">
                                {lang === 'ar' ? 'اختر المشروب:' : 'Choose Drink:'}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {sigCups.map((cup) => {
                                  const selected = activePreviewCup?.id === cup.id;
                                  return (
                                    <button
                                      key={cup.id}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSigPreviewCupId(cup.id);
                                      }}
                                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-[#111113] text-white border-[#111113]'
                                          : 'bg-[#FAFAFA] text-[#3F3F46] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                                      }`}
                                    >
                                      {formatDisplayName(lang === 'ar' ? cup.nameAr : cup.nameEn)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <div className="font-semibold text-[#111113]">
                                {lang === 'ar' ? 'اختر الصحن:' : 'Choose Bowl:'}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {sigBowls.map((bowl) => {
                                  const selected = activePreviewBowl?.id === bowl.id;
                                  return (
                                    <button
                                      key={bowl.id}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSigPreviewBowlId(bowl.id);
                                      }}
                                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                        selected
                                          ? 'bg-[#111113] text-white border-[#111113]'
                                          : 'bg-[#FAFAFA] text-[#3F3F46] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                                      }`}
                                    >
                                      {formatDisplayName(lang === 'ar' ? bowl.nameAr : bowl.nameEn)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {sigAllergen && (
                              <div className="pt-1 flex items-start gap-1.5 text-[11px] text-[#5C5C62]">
                                <AlertCircle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                                <span>
                                  <strong className="text-[#111113] font-semibold me-1">
                                    {lang === 'ar' ? 'الحساسية:' : 'Allergens:'}
                                  </strong>{' '}
                                  <span>{lang === 'ar' ? sigAllergen.ar : sigAllergen.en}</span>
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-[#5C5C62] inline-flex items-center flex-wrap gap-1">
                            <span>
                              {lang === 'ar' ? 'إضافة علبة صلصة (' : 'Extra sauce cup ('}
                            </span>
                            <bdi dir="ltr" className="font-mono-num">
                              60
                            </bdi>
                            <span>{t(lang, 'ml')}):</span>{' '}
                            <bdi dir="ltr" className="font-mono-num font-semibold text-[#111113]">
                              {defaultToppingPrice}
                            </bdi>
                            <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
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
                      <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                      {catSub && <p className="text-xs text-[#71717A] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-[#71717A] tabular-nums shrink-0 whitespace-nowrap">
                      <bdi dir="ltr" className="font-mono-num font-semibold">
                        {catProducts.length}
                      </bdi>
                      <span>
                        {lang === 'ar'
                          ? catProducts.length >= 3 && catProducts.length <= 10
                            ? 'أصناف'
                            : 'صنف'
                          : catProducts.length === 1
                          ? 'item'
                          : 'items'}
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {catProducts.map((product) => {
                      const photo = resolveProductPhoto(product);
                      const title = formatDisplayName(
                        lang === 'ar' ? product.nameAr : product.nameEn
                      );
                      const description = formatMenuDescription(
                        lang === 'ar' ? product.descriptionAr : product.descriptionEn,
                        lang,
                        product.id
                      );
                      const allergen = PRODUCT_ALLERGENS_META[product.id];
                      const hasDualSize =
                        product.price !== null &&
                        product.largePrice !== null &&
                        product.largePrice !== undefined;
                      const singlePortion = !hasDualSize
                        ? formatProductPortion(product, lang)
                        : '';
                      const smallPortionLabel = hasDualSize
                        ? formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang)
                        : '';
                      const largePortionLabel = hasDualSize
                        ? formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang)
                        : '';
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
                          <div className="relative aspect-[4/3] w-full bg-[#F4F4F5] overflow-hidden shrink-0">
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
                                <h3 className="text-lg font-bold text-[#111113] leading-snug min-w-0">
                                  {title}
                                </h3>
                                {singlePortion && (
                                  <span className="font-mono-num text-xs text-[#5C5C62] whitespace-nowrap shrink-0 mt-0.5">
                                    {singlePortion}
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
                                  <span className="text-[#71717A] font-normal me-1">
                                    {lang === 'ar' ? 'النكهات:' : 'Flavors:'}
                                  </span>{' '}
                                  <span>
                                    {productFlavors
                                      .map((f) =>
                                        formatDisplayName(lang === 'ar' ? f.nameAr : f.nameEn)
                                      )
                                      .join(' · ')}
                                  </span>
                                </p>
                              )}

                              {allergen && (
                                <div className="mt-2.5 flex items-start gap-1.5 text-[11px] text-[#5C5C62]">
                                  <AlertCircle className="w-3.5 h-3.5 text-[#111113] shrink-0 mt-0.5" />
                                  <span>
                                    <strong className="text-[#111113] font-semibold me-1">
                                      {lang === 'ar' ? 'الحساسية:' : 'Allergens:'}
                                    </strong>{' '}
                                    <span>{lang === 'ar' ? allergen.ar : allergen.en}</span>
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
                                    <span className="inline-flex items-center gap-1 flex-wrap">
                                      <span className="font-semibold text-[#111113] group-hover/size:text-white">
                                        {lang === 'ar' ? 'صغير' : 'Small'}
                                      </span>
                                      <span>({smallPortionLabel})</span>
                                    </span>
                                    {orderingEnabled && product.available && (
                                      <Plus className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </div>
                                  <div className="font-mono-num text-base font-bold mt-0.5 inline-flex items-center gap-1">
                                    <bdi dir="ltr">{product.price}</bdi>
                                    <SaudiRiyalSymbol className="h-[0.8em] w-auto opacity-80" />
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
                                    <span className="inline-flex items-center gap-1 flex-wrap">
                                      <span className="font-semibold text-[#111113] group-hover/size:text-white">
                                        {lang === 'ar' ? 'كبير' : 'Large'}
                                      </span>
                                      <span>({largePortionLabel})</span>
                                    </span>
                                    {orderingEnabled && product.available && (
                                      <Plus className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                  </div>
                                  <div className="font-mono-num text-base font-bold mt-0.5 inline-flex items-center gap-1">
                                    <bdi dir="ltr">{product.largePrice}</bdi>
                                    <SaudiRiyalSymbol className="h-[0.8em] w-auto opacity-80" />
                                  </div>
                                </button>
                              </div>
                            ) : (
                              <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                {product.price !== null ? (
                                  <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-center gap-1.5">
                                    <bdi dir="ltr">{product.price}</bdi>
                                    <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#5C5C62]" />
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
                    <div className="w-full min-w-0 bg-white border border-[#111113] rounded-xl p-4 sm:p-5 flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[#111113] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1 space-y-1 text-xs sm:text-sm leading-relaxed break-words">
                        <div className="font-bold text-[#111113]">
                          {lang === 'ar' ? 'تنبيه مهم' : 'Important Notice'}
                        </div>
                        <p className="text-[#3F3F46]">
                          {lang === 'ar'
                            ? 'بعض مشروباتنا تحتوي على الكافيين ومشروبات الطاقة. يرجى الانتباه عند الطلب، خاصّةً للأطفال والحوامل والأشخاص الحساسين للكافيين أو الذين يُنصحون بتجنب المنبهات.'
                            : 'Some of our beverages contain caffeine and energy drinks. Please be mindful when ordering, especially for children, pregnant women, and individuals sensitive to caffeine or advised to avoid stimulants.'}
                        </p>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}

            {filteredProducts.length === 0 &&
              (isSearching
                ? filteredSauces.length === 0
                : activeCategoryId !== 'cat_daily_special' &&
                  (activeCategoryId !== 'cat_toppings' || filteredSauces.length === 0)) && (
                <div className="bg-white border border-[#E6E6E8] rounded-xl p-8 text-center">
                  <p className="text-sm text-[#5C5C62]">
                    {searchQuery.trim() ? t(lang, 'noSearchResults') : t(lang, 'emptyCategory')}
                  </p>
                </div>
              )}

            {/* Official Allergen Information Section */}
            <section className="bg-white border border-[#E6E6E8] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3 pb-3 border-b border-[#F0F0F2]">
                <ShieldAlert className="w-5 h-5 text-[#111113] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                    {lang === 'ar' ? 'مسببات الحساسية' : 'Allergen Information'}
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
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#111113] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-medium">
                      {lang === 'ar' ? item.ar : item.en}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="pt-3 border-t border-[#F0F0F2] space-y-1 text-xs sm:text-sm text-[#5C5C62] leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? hasAnyContactInfo
                      ? 'قد تحتوي بعض المنتجات على آثار من مسببات الحساسية نتيجة التحضير في بيئة مشتركة. يرجى إبلاغنا مسبقاً في حال وجود أي حساسية غذائية قبل الطلب عبر الملاحظات أو التواصل المباشر أدناه.'
                      : 'قد تحتوي بعض المنتجات على آثار من مسببات الحساسية نتيجة التحضير في بيئة مشتركة. يرجى إبلاغنا مسبقاً في حال وجود أي حساسية غذائية قبل الطلب عبر ملاحظات السلة أو عند الشباك.'
                    : hasAnyContactInfo
                    ? 'Some items may contain traces of allergens due to preparation in a shared kitchen environment. Please inform us in advance of any food allergies via order notes or our contact details below.'
                    : 'Some items may contain traces of allergens due to preparation in a shared kitchen environment. Please inform us in advance of any food allergies via order notes or at the pickup window.'}
                </p>
                <p className="font-semibold text-[#111113] pt-0.5">
                  {lang === 'ar' ? 'سلامتكم تهمّنا!' : 'Your safety matters to us!'}
                </p>
              </div>
            </section>

            {/* Contact, Location, Working Hours & Social Section — rendered ONLY with real data */}
            {hasAnyContactInfo && (
              <section
                id="contact-info"
                className="bg-white border border-[#E6E6E8] rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#F0F0F2]">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                      {lang === 'ar'
                        ? 'التواصل والموقع وساعات العمل'
                        : 'Contact, Location & Hours'}
                    </h2>
                    <p className="text-xs text-[#5C5C62] mt-0.5">
                      {lang === 'ar'
                        ? 'نسعد بخدمتكم واستقبال ملاحظاتكم أو استفسارات الحساسية الغذائية.'
                        : 'Happy to serve you and assist with orders or food allergy questions.'}
                    </p>
                  </div>
                </div>

                {infoCardCount > 0 && (
                  <div
                    className={`grid grid-cols-1 gap-4 text-xs sm:text-sm ${
                      infoCardCount === 3
                        ? 'md:grid-cols-3'
                        : infoCardCount === 2
                        ? 'md:grid-cols-2'
                        : ''
                    }`}
                  >
                    {/* Location & Maps */}
                    {hasLocationCard && (
                      <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                        <div className="flex items-center gap-2 font-bold text-[#111113]">
                          <MapPin className="w-4 h-4 shrink-0" />
                          <span>{lang === 'ar' ? 'موقع الفود ترك' : 'Food Truck Location'}</span>
                        </div>
                        {locationText && (
                          <p className="text-[#3F3F46] leading-relaxed">{locationText}</p>
                        )}
                        {mapsUrl && (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111113] underline underline-offset-4 hover:opacity-75 pt-0.5"
                          >
                            <span>
                              {lang === 'ar' ? 'افتح في خرائط قوقل' : 'Open in Google Maps'}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    )}

                    {/* Working Hours */}
                    {hasHoursCard && (
                      <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                        <div className="flex items-center gap-2 font-bold text-[#111113]">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>{lang === 'ar' ? 'ساعات العمل' : 'Working Hours'}</span>
                        </div>
                        <p className="text-[#3F3F46] leading-relaxed">{workingHoursText}</p>
                      </div>
                    )}

                    {/* Phone & WhatsApp */}
                    {hasContactCard && (
                      <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                        <div className="flex items-center gap-2 font-bold text-[#111113]">
                          <Phone className="w-4 h-4 shrink-0" />
                          <span>{lang === 'ar' ? 'تواصل معنا' : 'Contact Us'}</span>
                        </div>
                        <div className="space-y-2">
                          {contactPhone && (
                            <div>
                              <a
                                href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                                className="inline-flex items-center gap-1.5 font-mono-num font-semibold text-[#111113] hover:underline"
                              >
                                <bdi dir="ltr">{contactPhone}</bdi>
                              </a>
                            </div>
                          )}
                          {whatsappHref && (
                            <a
                              href={whatsappHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>{lang === 'ar' ? 'تواصل عبر واتساب' : 'Chat on WhatsApp'}</span>
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {hasSocialLinks && (
                  <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-[#5C5C62] me-1">
                      {lang === 'ar' ? 'تابعنا:' : 'Follow us:'}
                    </span>
                    {instagramHandle && (
                      <a
                        href={`https://instagram.com/${encodeURIComponent(instagramHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] font-semibold text-[#111113] transition-colors"
                      >
                        <span>{lang === 'ar' ? 'إنستغرام' : 'Instagram'}</span>
                        <bdi dir="ltr" className="text-[#5C5C62]">
                          @{instagramHandle}
                        </bdi>
                      </a>
                    )}
                    {tiktokHandle && (
                      <a
                        href={`https://tiktok.com/@${encodeURIComponent(tiktokHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] font-semibold text-[#111113] transition-colors"
                      >
                        <span>{lang === 'ar' ? 'تيك توك' : 'TikTok'}</span>
                        <bdi dir="ltr" className="text-[#5C5C62]">
                          @{tiktokHandle}
                        </bdi>
                      </a>
                    )}
                    {snapchatHandle && (
                      <a
                        href={`https://www.snapchat.com/add/${encodeURIComponent(snapchatHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] font-semibold text-[#111113] transition-colors"
                      >
                        <span>{lang === 'ar' ? 'سناب شات' : 'Snapchat'}</span>
                        <bdi dir="ltr" className="text-[#5C5C62]">
                          @{snapchatHandle}
                        </bdi>
                      </a>
                    )}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      {/* Clean Menu Footer */}
      <footer
        className={`pt-6 px-4 text-center text-xs text-[#71717A] border-t border-[#ECECEE] bg-white space-y-1.5 ${
          hasBothBottomBars ? 'pb-44' : hasAnyBottomBar ? 'pb-28' : 'pb-10'
        }`}
      >
        <div className="font-semibold text-[#111113]">{t(lang, 'brandFull')}</div>
        <div>
          {lang === 'ar'
            ? 'اطلب إلكترونياً واستلم من الشباك · جميع الأسعار بالريال السعودي'
            : 'Order online for truck pickup · All prices in SAR'}
        </div>
        {(contactPhone || mapsUrl) && (
          <div className="flex items-center justify-center flex-wrap gap-3 pt-1">
            {contactPhone && (
              <a
                href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                className="font-mono-num text-[#111113] hover:underline"
              >
                <bdi dir="ltr">{contactPhone}</bdi>
              </a>
            )}
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-700 font-semibold hover:underline"
              >
                {lang === 'ar' ? 'واتساب' : 'WhatsApp'}
              </a>
            )}
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#111113] hover:underline"
              >
                {lang === 'ar' ? 'الموقع على الخريطة' : 'Google Maps'}
              </a>
            )}
          </div>
        )}
      </footer>

      {/* Subtle Added Toast */}
      {addedToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 bg-[#111113] text-white text-xs font-semibold rounded-lg shadow-lg flex items-center gap-2 pointer-events-none">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'ar' ? `تمت إضافة ${addedToast}` : `Added ${addedToast}`}</span>
        </div>
      )}

      {/* Persistent Sticky Bottom Bar: Active Order Tracking NEVER disappears when adding a new cart */}
      {hasAnyBottomBar && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E6E6E8] px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <div className="max-w-5xl mx-auto space-y-2">
            {/* Live Order Tracker Strip (Always visible while customer has an active order) */}
            {activeReceipt && (
              <button
                type="button"
                onClick={() => {
                  setCartDrawerMode('receipt');
                  setCartOpen(true);
                }}
                className={`w-full ${
                  cartItemCount > 0 ? 'h-10 px-3.5' : 'h-12 px-4 sm:px-5'
                } text-white rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                  activeReceipt.order.status === 'ready'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : cartItemCount > 0
                    ? 'bg-[#27272A] hover:bg-[#111113]'
                    : 'bg-[#111113] hover:bg-[#27272A]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {activeReceipt.order.status === 'ready' ? (
                    <BellRing className="w-4 h-4 shrink-0 animate-bounce" />
                  ) : (
                    <Clock className="w-4 h-4 shrink-0" />
                  )}
                  <span className="text-xs sm:text-sm font-bold whitespace-nowrap inline-flex items-center gap-1.5">
                    <span>{lang === 'ar' ? 'طلبك' : 'Order'}</span>
                    <bdi dir="ltr" className="font-mono-num">
                      #{activeReceipt.order.orderNumber}
                    </bdi>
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
                    ? 'متابعة الطلب · عرض الإيصال'
                    : 'Track Order · View Receipt'}
                </span>
              </button>
            )}

            {/* Shopping Cart Submit Bar */}
            {cartItemCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCartDrawerMode('cart');
                  setCartOpen(true);
                }}
                className="w-full h-12 px-4 sm:px-5 bg-[#111113] hover:bg-[#27272A] text-white rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span className="text-sm font-bold whitespace-nowrap">
                    {lang === 'ar' ? 'مراجعة وإرسال الطلب' : 'Review & Submit Order'}
                  </span>
                  <bdi dir="ltr" className="text-xs text-white/75 font-mono-num whitespace-nowrap">
                    ({cartItemCount})
                  </bdi>
                </div>
                <span className="font-mono-num text-sm sm:text-base font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                  <bdi dir="ltr">{cartTotal}</bdi>
                  <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Smart Buzzer Full-Attention Ready Alert Modal */}
      {orderingEnabled && readyAlertOpen && activeReceipt && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={handleDismissReadyAlert}
          role="alertdialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'طلبك جاهز للاستلام' : 'Your order is ready'}
        >
          <div
            className="w-full max-w-md bg-emerald-600 text-white rounded-3xl p-6 sm:p-8 text-center shadow-2xl border-2 border-emerald-300/60 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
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
              <div className="mt-1">
                <bdi
                  dir="ltr"
                  className="font-mono-num text-5xl font-extrabold tracking-tight text-emerald-700 inline-block"
                >
                  #{activeReceipt.order.orderNumber}
                </bdi>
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
            </div>
          </div>
        </div>
      )}

      {/* Product Customization & Add-to-Order Modal */}
      <ProductDetailModal
        product={selectedProduct}
        category={categories.find((c) => c.id === selectedProduct?.categoryId)}
        products={products}
        modifiers={modifiers}
        defaultToppingPrice={defaultToppingPrice}
        lang={lang}
        orderingEnabled={orderingEnabled}
        initialCupId={
          selectedProduct?.id === 'prod_signature' ? sigPreviewCupId || undefined : undefined
        }
        initialBowlId={
          selectedProduct?.id === 'prod_signature' ? sigPreviewBowlId || undefined : undefined
        }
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
          initialViewMode={cartDrawerMode}
          loyaltyMember={loyaltyMember}
          onLoyaltyMemberUpdated={setLoyaltyMember}
          onOpenLoyaltyAuth={() => {
            setCartOpen(false);
            setLoyaltyAuthOpen(true);
          }}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOrderSubmitted={(receipt) => {
            alertedReadyOrderIdRef.current = null;
            setActiveReceipt(receipt);
            if (receipt.loyaltyMember) {
              setLoyaltyMember(receipt.loyaltyMember);
            }
          }}
          onReceiptStatusUpdated={handleReceiptStatusUpdated}
          onStartNewOrder={() => {
            // Keep active order tracking bar alive while customer browses & builds a new order
            setCartDrawerMode('cart');
            setCartOpen(false);
          }}
          onDismissReceipt={() => {
            stopCustomerReadyAlarm();
            setReadyAlertOpen(false);
            alertedReadyOrderIdRef.current = null;
            setActiveReceipt(null);
            setCartOpen(false);
          }}
        />
      )}

      {/* Customer Loyalty SMS OTP Sign-In Modal (Tawked Verify) */}
      {orderingEnabled && (
        <LoyaltyAuthModal
          open={loyaltyAuthOpen}
          lang={lang}
          onSuccess={(member) => setLoyaltyMember(member)}
          onClose={() => setLoyaltyAuthOpen(false)}
        />
      )}
    </div>
  );
}

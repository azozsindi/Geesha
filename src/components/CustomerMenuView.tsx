import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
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
  Receipt,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Volume2,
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
  DEFAULT_SAUCE_IMAGES,
  OFFICIAL_ALLERGEN_LIST,
  PRODUCT_ALLERGENS_META,
  SAUCE_ALLERGENS_META,
  SAUCE_INGREDIENTS_META,
  resolveProductAllergens,
  resolveProductImageAlt,
  resolveSignatureComboImage,
} from '../catalog/defaultMenu';
import {
  bindAutoAudioUnlock,
  hasUnlockedAudioGesture,
  playCustomerTestChime,
  startCustomerReadyAlarm,
  stopCustomerReadyAlarm,
  unlockAudioAlerts,
} from '../lib/alertSound';
import {
  getPushCapabilities,
  requestNotificationPermissionIfNeeded,
  showOrderReadyBrowserNotification,
  subscribeOrderToPush,
} from '../lib/pushClient';
import { BrandLogo } from './BrandLogo';
import { ProductImage } from './ProductImage';
import { ProductDetailModal } from './ProductDetailModal';
import { OrderCartDrawer } from './OrderCartDrawer';
import { LoyaltyAuthModal } from './LoyaltyAuthModal';
import { PrivacyTermsModal } from './PrivacyTermsModal';
import { PWAInstallButton } from './PWAInstallButton';
import { PromoTickerBar } from './PromoTickerBar';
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
  matchesMenuSearch,
} from '../lib/formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  SIGNATURE_PRODUCT_ID,
  formatSar,
  getActiveLaunchDiscountPercent,
  isKeptPriceModeActive,
  repriceCartItems,
  resolveItemPricing,
  roundSar,
} from '../lib/pricing';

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
const READY_SOUND_PLAYED_KEY = 'geesha_ready_sound_played_v1';
const READY_ALERT_DISMISSED_KEY = 'geesha_ready_alert_dismissed_v1';
const RECEIPT_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours

function readStoredOrderIdSet(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

function hasStoredOrderFlag(key: string, orderId: string): boolean {
  return readStoredOrderIdSet(key).includes(orderId);
}

function markStoredOrderFlag(key: string, orderId: string): void {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    const existing = readStoredOrderIdSet(key);
    if (existing.includes(orderId)) return;
    const next = [...existing.slice(-24), orderId];
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage restrictions
  }
}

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
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);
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
  const [loyaltyMobileExpanded, setLoyaltyMobileExpanded] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [tickerDismissed, setTickerDismissed] = useState(false);
  const [alertsActivated, setAlertsActivated] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return getPushCapabilities().permission === 'granted';
  });
  const [activatingAlerts, setActivatingAlerts] = useState(false);
  const [alertFeedbackMsg, setAlertFeedbackMsg] = useState<string | null>(null);
  const alertedReadyOrderIdRef = useRef<string | null>(null);
  const lastObservedStatusRef = useRef<{ orderId: string; status: OrderStatus } | null>(null);
  const restoredOrderIdOnMountRef = useRef<string | null>(activeReceipt?.order.id ?? null);
  const restoredStatusOnMountRef = useRef<OrderStatus | null>(activeReceipt?.order.status ?? null);
  const initialMountSyncDoneRef = useRef<boolean>(!activeReceipt);
  const alertFeedbackTimerRef = useRef<number | null>(null);

  // Defer preloading the compact combo WebPs until browser is idle so first paint stays instant on mobile
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      const suffix = window.innerWidth < 640 ? '-480.webp' : '-768.webp';
      ALL_SIGNATURE_COMBO_URLS.forEach((url) => {
        const img = new window.Image();
        img.src = url.endsWith('.webp') ? url.replace(/\.webp$/, suffix) : url;
      });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (alertFeedbackTimerRef.current !== null) {
        window.clearTimeout(alertFeedbackTimerRef.current);
      }
    };
  }, []);

  const headerRef = useRef<HTMLElement | null>(null);
  const categoryBarRef = useRef<HTMLElement | null>(null);
  const menuMainRef = useRef<HTMLElement | null>(null);
  const menuResultsRef = useRef<HTMLDivElement | null>(null);

  const orderingEnabled = mode !== 'preview';

  const handleDismissReadyAlert = useCallback(() => {
    stopCustomerReadyAlarm();
    if (activeReceipt?.order.id) {
      markStoredOrderFlag(READY_ALERT_DISMISSED_KEY, activeReceipt.order.id);
      markStoredOrderFlag(READY_SOUND_PLAYED_KEY, activeReceipt.order.id);
    }
    setReadyAlertOpen(false);
  }, [activeReceipt?.order.id]);

  const handleViewReceiptFromReadyAlert = useCallback(() => {
    handleDismissReadyAlert();
    setCartDrawerMode('receipt');
    setCartOpen(true);
  }, [handleDismissReadyAlert]);

  const handleEnableOrderAlerts = useCallback(async () => {
    if (activatingAlerts) return;
    // Play loud test chime + short vibration immediately inside the user click gesture
    playCustomerTestChime();
    setAlertsActivated(true);
    setActivatingAlerts(true);
    try {
      const caps = getPushCapabilities();
      if (caps.supported && caps.permission === 'default') {
        await requestNotificationPermissionIfNeeded().catch(() => 'default' as const);
      }
      if (activeReceipt) {
        await subscribeOrderToPush(activeReceipt.order.id, activeReceipt.trackingToken, {
          promptPermission: false,
        }).catch(() => 'error' as const);
      }
    } finally {
      setActivatingAlerts(false);
      setAlertFeedbackMsg(
        lang === 'ar'
          ? 'تم تفعيل التنبيه بنجاح — ستسمع هذا الصوت عند جاهزية طلبك'
          : 'Alerts enabled — you will hear this chime when your order is ready'
      );
      if (alertFeedbackTimerRef.current !== null) {
        window.clearTimeout(alertFeedbackTimerRef.current);
      }
      alertFeedbackTimerRef.current = window.setTimeout(() => {
        setAlertFeedbackMsg(null);
      }, 4500);
    }
  }, [activatingAlerts, activeReceipt, lang]);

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

  // Immediately verify restored order status on mount, on tab return (visibility/pageshow), & via background polling
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) return;
    const status = activeReceipt.order.status;
    if (status === 'completed' || status === 'cancelled') return;

    let cancelled = false;
    const syncNow = () => {
      void fetchOrderTrackingStatus(activeReceipt.order.id, activeReceipt.trackingToken)
        .then((res) => {
          if (cancelled) return;
          const isInitialSync = !initialMountSyncDoneRef.current;
          initialMountSyncDoneRef.current = true;
          if (isInitialSync && res.status === 'ready') {
            restoredStatusOnMountRef.current = 'ready';
          }
          if (res.status !== activeReceipt.order.status) {
            setActiveReceipt((prev) =>
              prev ? { ...prev, order: { ...prev.order, status: res.status } } : prev
            );
          }
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          initialMountSyncDoneRef.current = true;
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'ORDER_NOT_FOUND') {
            setActiveReceipt(null);
            try {
              window.localStorage.removeItem(ACTIVE_RECEIPT_KEY);
              window.sessionStorage.removeItem(ACTIVE_RECEIPT_KEY);
            } catch {
              // Ignore storage restrictions
            }
          }
        });
    };

    syncNow();

    const pollTimer = window.setInterval(syncNow, 5000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncNow();
      }
    };
    const handlePageShow = () => {
      syncNow();
    };
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data && data.type === 'GEESHA_OPEN_ORDER') {
        setCartDrawerMode('receipt');
        setCartOpen(true);
        syncNow();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handlePageShow);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handlePageShow);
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

  const handleSelectCategory = useCallback((catId: string, scrollToResults = true) => {
    setActiveCategoryId(catId);
    if (!scrollToResults) return;
    window.requestAnimationFrame(() => {
      const anchor = menuResultsRef.current ?? menuMainRef.current;
      if (!anchor) return;
      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 72;
      const barStyle = categoryBarRef.current
        ? window.getComputedStyle(categoryBarRef.current).position
        : '';
      const barHeight =
        barStyle === 'sticky'
          ? categoryBarRef.current?.getBoundingClientRect().height ?? 0
          : 0;
      const offset = headerHeight + barHeight + 24;
      const targetTop = Math.max(
        0,
        anchor.getBoundingClientRect().top + window.scrollY - offset
      );
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({
        top: targetTop,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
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

  const handleOpenEditCartItem = useCallback(
    (cartItem: CartItem) => {
      if (cartItem.kind !== 'product') return;
      const prod = products.find((p) => p.id === cartItem.itemId);
      if (!prod) return;
      setEditingCartItem(cartItem);
      setSelectedProduct(prod);
    },
    [products]
  );

  const handleSaveEditedCartItem = useCallback(
    (updated: CartItem) => {
      if (!editingCartItem) {
        handleAddToCart(updated);
        return;
      }
      const oldKey = editingCartItem.cartKey;
      setCart((prev) => {
        const oldIdx = prev.findIndex((i) => i.cartKey === oldKey);
        if (oldIdx === -1) return [...prev, updated];

        // If the updated customization matches another existing line, merge into that line and remove the old one
        const duplicateIdx = prev.findIndex(
          (i, idx) => idx !== oldIdx && i.cartKey === updated.cartKey
        );
        if (duplicateIdx !== -1) {
          return prev
            .map((item, idx) =>
              idx === duplicateIdx
                ? { ...updated, quantity: Math.min(20, item.quantity + updated.quantity) }
                : item
            )
            .filter((_, idx) => idx !== oldIdx);
        }

        const next = [...prev];
        next[oldIdx] = updated;
        return next;
      });
      setEditingCartItem(null);
      triggerAddedToast(lang === 'ar' ? updated.nameAr : updated.nameEn);
    },
    [editingCartItem, handleAddToCart, lang, triggerAddedToast]
  );

  const promoBoard = storeSettings?.promoBoard ?? null;
  const activeLaunchPct = getActiveLaunchDiscountPercent(promoBoard);
  const keptModeActive = isKeptPriceModeActive(promoBoard);
  const defaultSaucePriceInfo = resolveItemPricing(defaultToppingPrice, promoBoard);

  const handleQuickAddProduct = useCallback(
    (product: MenuProduct, size: 'standard' | 'small' | 'large') => {
      if (!orderingEnabled || !product.available || product.price === null) return;
      const rawBasePrice =
        size === 'large' ? product.largePrice ?? product.price : product.price;
      const pricing = resolveItemPricing(rawBasePrice, promoBoard, {
        isSignatureCup: product.id === SIGNATURE_PRODUCT_ID,
      });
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
        unitPrice: pricing.finalPrice,
        originalUnitPrice: pricing.originalPrice,
        quantity: 1,
      });
    },
    [handleAddToCart, lang, orderingEnabled, promoBoard]
  );

  const handleQuickAddSauce = useCallback(
    (sauce: MenuModifier) => {
      if (!orderingEnabled) return;
      const rawPrice = sauce.price ?? defaultToppingPrice;
      const pricing = resolveItemPricing(rawPrice, promoBoard);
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
        unitPrice: pricing.finalPrice,
        originalUnitPrice: pricing.originalPrice,
        quantity: 1,
      });
    },
    [defaultToppingPrice, handleAddToCart, lang, orderingEnabled, promoBoard]
  );

  // Trigger Smart Buzzer alarm + persistent modal + browser notification once per transition to 'ready'
  useEffect(() => {
    if (!orderingEnabled || !activeReceipt) {
      lastObservedStatusRef.current = null;
      return;
    }
    const { id, orderNumber, customerName, status } = activeReceipt.order;
    const prevObserved = lastObservedStatusRef.current;
    const wasWaitingInThisSession =
      prevObserved?.orderId === id &&
      (prevObserved.status === 'new' || prevObserved.status === 'preparing');
    const wasRestoredAlreadyReady =
      restoredOrderIdOnMountRef.current === id && restoredStatusOnMountRef.current === 'ready';

    lastObservedStatusRef.current = { orderId: id, status };

    if (status === 'ready') {
      const alreadyDismissed = hasStoredOrderFlag(READY_ALERT_DISMISSED_KEY, id);
      const alreadySoundPlayed = hasStoredOrderFlag(READY_SOUND_PLAYED_KEY, id);

      if (!alreadyDismissed) {
        setReadyAlertOpen(true);
      }

      if (!alreadySoundPlayed && alertedReadyOrderIdRef.current !== id) {
        alertedReadyOrderIdRef.current = id;

        // Play loud multi-cycle chime + strong vibration ONLY on a live transition to 'ready'
        // (or if user already interacted on page and order was not simply reopened while already ready)
        const shouldPlayLiveAudio =
          wasWaitingInThisSession || (!wasRestoredAlreadyReady && hasUnlockedAudioGesture());

        if (shouldPlayLiveAudio) {
          markStoredOrderFlag(READY_SOUND_PLAYED_KEY, id);
          startCustomerReadyAlarm(3);
          void showOrderReadyBrowserNotification({
            orderId: id,
            orderNumber,
            customerName,
            lang,
            onFocusOrder: () => {
              setCartDrawerMode('receipt');
              setCartOpen(true);
            },
          });
        }
      }
    } else if (status === 'completed' || status === 'cancelled') {
      stopCustomerReadyAlarm();
      setReadyAlertOpen(false);
    }
  }, [activeReceipt, lang, orderingEnabled]);

  const handleReceiptStatusUpdated = useCallback((status: OrderStatus) => {
    setActiveReceipt((prev) =>
      prev ? { ...prev, order: { ...prev.order, status } } : prev
    );
  }, []);

  const effectiveCart = useMemo(
    () => repriceCartItems(cart, products, modifiers, defaultToppingPrice, promoBoard),
    [cart, products, modifiers, defaultToppingPrice, promoBoard]
  );

  const cartItemCount = useMemo(
    () => effectiveCart.reduce((sum, item) => sum + item.quantity, 0),
    [effectiveCart]
  );
  const cartTotal = useMemo(
    () =>
      roundSar(
        effectiveCart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
      ),
    [effectiveCart]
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

  // Only show categories that have at least 1 approved visible product, plus Sauce Cups
  const activeMenuCategories = useMemo(() => {
    return visibleCategories.filter((cat) => {
      if (cat.id === 'cat_toppings') return true;
      return approvedVisibleProducts.some((p) => p.categoryId === cat.id);
    });
  }, [visibleCategories, approvedVisibleProducts]);

  const isSearching = searchQuery.trim().length > 0;

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim();
    return approvedVisibleProducts.filter((p) => {
      // When searching, search across ALL categories even if a category tab is active
      if (!q && activeCategoryId !== 'all' && p.categoryId !== activeCategoryId) return false;
      if (!q) return true;
      const cat = categories.find((c) => c.id === p.categoryId);
      const linkedFields = modifiers
        .filter((m) => m.active && m.isApproved && m.productIds.includes(p.id))
        .flatMap((m) => [formatDisplayName(m.nameAr), formatDisplayName(m.nameEn)]);
      return matchesMenuSearch(q, [
        formatDisplayName(p.nameAr),
        formatDisplayName(p.nameEn),
        p.nameAr,
        p.nameEn,
        p.descriptionAr,
        p.descriptionEn,
        cat?.nameAr ?? '',
        cat?.nameEn ?? '',
        ...linkedFields,
      ]);
    });
  }, [approvedVisibleProducts, activeCategoryId, searchQuery, modifiers, categories]);

  const filteredSauces = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return approvedToppings;
    return approvedToppings.filter((m) => {
      const meta = SAUCE_INGREDIENTS_META[m.id];
      return matchesMenuSearch(q, [
        formatDisplayName(m.nameAr),
        formatDisplayName(m.nameEn),
        m.nameAr,
        m.nameEn,
        meta?.ar ?? '',
        meta?.en ?? '',
      ]);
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
  const rawWorkingHours =
    lang === 'ar'
      ? storeSettings?.workingHoursAr?.trim() || ''
      : storeSettings?.workingHoursEn?.trim() || '';
  const workingHoursText = rawWorkingHours
    .replace(/\s*\(?(?:هذه\s+)?أوقات مؤقتة قابلة للتعديل من (?:لوحة )?الإدارة\.?\)?/g, '')
    .replace(/\s*\(?(?:temporary|placeholder)[^)]*Admin[^)]*\)?\.?/gi, '')
    .trim();
  const instagramHandle = storeSettings?.instagramHandle?.trim() || '';
  const tiktokHandle = storeSettings?.tiktokHandle?.trim() || '';
  const snapchatHandle = storeSettings?.snapchatHandle?.trim() || '';
  const hasSocialLinks = Boolean(instagramHandle || tiktokHandle || snapchatHandle);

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
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-[68px] sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <BrandLogo lang={lang} heightClass="h-9 sm:h-12" className="shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-xs sm:text-base font-bold text-[#111113] truncate">
                {t(lang, 'brandFull')}
              </div>
              <div className="text-[11px] sm:text-xs text-[#52525B] truncate">
                {lang === 'ar' ? 'قائمة الطعام الإلكترونية' : 'Digital Menu'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {orderingEnabled && (
              <button
                type="button"
                onClick={() => {
                  unlockAudioAlerts();
                  setCartDrawerMode('receipt');
                  setCartOpen(true);
                }}
                aria-label={
                  activeReceipt
                    ? lang === 'ar'
                      ? `طلباتي — طلب #${activeReceipt.order.orderNumber}`
                      : `My Orders — Order #${activeReceipt.order.orderNumber}`
                    : lang === 'ar'
                    ? 'طلباتي'
                    : 'My Orders'
                }
                className={`relative inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeReceipt?.order.status === 'ready'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-sm'
                    : activeReceipt &&
                      activeReceipt.order.status !== 'completed' &&
                      activeReceipt.order.status !== 'cancelled'
                    ? 'bg-[#FAFAFA] hover:bg-[#F3F3F5] text-[#111113] border-[#111113]'
                    : 'bg-[#FAFAFA] hover:bg-[#F3F3F5] text-[#111113] border-[#E6E6E8] hover:border-[#111113]'
                }`}
              >
                {activeReceipt?.order.status === 'ready' ? (
                  <BellRing className="w-3.5 h-3.5 shrink-0 animate-bounce" />
                ) : (
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{lang === 'ar' ? 'طلباتي' : 'My Orders'}</span>
                {activeReceipt &&
                  activeReceipt.order.status !== 'completed' &&
                  activeReceipt.order.status !== 'cancelled' && (
                    <span
                      className={`inline-flex items-center gap-1 font-mono-num text-[11px] font-bold px-1.5 py-0.5 rounded-md leading-none ${
                        activeReceipt.order.status === 'ready'
                          ? 'bg-white/20 text-white'
                          : 'bg-[#111113] text-white'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                          activeReceipt.order.status === 'ready' ? 'bg-white' : 'bg-emerald-400'
                        }`}
                      />
                      <bdi dir="ltr">#{activeReceipt.order.orderNumber}</bdi>
                    </span>
                  )}
              </button>
            )}
            {orderingEnabled && <PWAInstallButton lang={lang} />}
            <button
              type="button"
              onClick={onToggleLanguage}
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'switchLang')}
            </button>
          </div>
        </div>
      </header>

      {/* Admin-Controlled Moving Offers Ticker Banner (Slim, non-sticky, touch-pausable, dismissible) */}
      {!tickerDismissed &&
        promoBoard &&
        promoBoard.tickerEnabled !== false &&
        (keptModeActive || activeLaunchPct > 0 || promoBoard.enabled) && (
          <PromoTickerBar
            lang={lang}
            promoBoard={promoBoard}
            dismissible
            onDismiss={() => setTickerDismissed(true)}
            onClickOffer={() => {
              if (searchQuery) setSearchQuery('');
              handleSelectCategory('all', true);
            }}
          />
        )}

      {/* Persistent Active-Order Strip: Ready Pickup Banner OR Enable Alerts Bar */}
      {orderingEnabled &&
        activeReceipt &&
        activeReceipt.order.status !== 'completed' &&
        activeReceipt.order.status !== 'cancelled' && (
          <div
            className={`border-b transition-colors ${
              activeReceipt.order.status === 'ready'
                ? 'bg-emerald-600 text-white border-emerald-700'
                : 'bg-[#111113] text-white border-[#27272A]'
            }`}
          >
            <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              {activeReceipt.order.status === 'ready' ? (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                      <BellRing className="w-4 h-4 text-white animate-bounce" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-extrabold leading-tight flex items-center flex-wrap gap-1.5">
                        <span>
                          {lang === 'ar'
                            ? 'طلبك جاهز للاستلام 🎉'
                            : 'Your Order is Ready! 🎉'}
                        </span>
                        <bdi
                          dir="ltr"
                          className="font-mono-num bg-white text-emerald-800 px-2 py-0.5 rounded-md text-xs font-extrabold"
                        >
                          #{activeReceipt.order.orderNumber}
                        </bdi>
                      </div>
                      <p className="text-[11px] sm:text-xs text-emerald-50 truncate">
                        {lang === 'ar'
                          ? `تفضّل يا ${activeReceipt.order.customerName} إلى شباك الاستلام`
                          : `${activeReceipt.order.customerName}, please head to the pickup window`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioAlerts();
                      setCartDrawerMode('receipt');
                      setCartOpen(true);
                    }}
                    className="px-3.5 py-1.5 bg-white text-emerald-800 hover:bg-emerald-50 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'عرض الإيصال' : 'View Receipt'}
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                      <BellRing className="w-3.5 h-3.5 text-emerald-400" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-tight flex items-center flex-wrap gap-1.5">
                        <span>
                          {activeReceipt.order.status === 'preparing'
                            ? lang === 'ar'
                              ? 'طلبك قيد التحضير الآن'
                              : 'Your order is being prepared'
                            : lang === 'ar'
                            ? 'تم استلام طلبك'
                            : 'Order received'}
                        </span>
                        <bdi
                          dir="ltr"
                          className="font-mono-num bg-white/15 text-white px-1.5 py-0.5 rounded text-[11px] font-bold"
                        >
                          #{activeReceipt.order.orderNumber}
                        </bdi>
                      </div>
                      <p className="text-[11px] text-white/75 leading-snug mt-0.5">
                        {alertFeedbackMsg
                          ? alertFeedbackMsg
                          : alertsActivated
                          ? lang === 'ar'
                            ? 'التنبيه الصوتي مفعّل — سننبّهك بصوت واضح فور جاهزية طلبك'
                            : 'Sound alert active — we will chime loudly when your order is ready'
                          : lang === 'ar'
                          ? 'اضغط «تفعيل التنبيه» لتجربة الصوت وتلقي تنبيه واضح فور جاهزية طلبك'
                          : 'Tap "Enable Alerts" to test the chime and get notified when ready'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={activatingAlerts}
                      onClick={() => void handleEnableOrderAlerts()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                        alertsActivated
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-[#111113]'
                          : 'bg-white hover:bg-[#F3F3F5] text-[#111113]'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {activatingAlerts
                          ? lang === 'ar'
                            ? 'جارٍ التفعيل...'
                            : 'Enabling...'
                          : alertsActivated
                          ? lang === 'ar'
                            ? 'تجربة الصوت ✓'
                            : 'Test Sound ✓'
                          : lang === 'ar'
                          ? 'تفعيل التنبيه'
                          : 'Enable Alerts'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudioAlerts();
                        setCartDrawerMode('receipt');
                        setCartOpen(true);
                      }}
                      className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {lang === 'ar' ? 'الإيصال' : 'Receipt'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

      {/* Menu Title Intro (non-sticky so sticky chrome stays slim and never clips product cards) */}
      <div className="bg-white border-b border-[#F0F0F2]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-2 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div>
            <h1 className="text-base sm:text-xl font-bold tracking-tight text-[#111113]">
              {lang === 'ar' ? 'قائمة الطعام' : 'Our Menu'}
            </h1>
            <p className="hidden sm:block text-xs text-[#3F3F46] mt-0.5">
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
      </div>

      {/* Slim Sticky Category Bar */}
      <section ref={categoryBarRef} className="bg-white/95 backdrop-blur-sm border-b border-[#E6E6E8] md:sticky md:top-16 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 sm:py-2.5">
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
        className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-9"
      >
        {loading ? null : (
          <>
            {/* Compact Top Utility Stack (Loyalty Card only — Promo Showcase Slides hidden from customer view) */}
            <div className="space-y-2.5 sm:space-y-4">

              {/* Optional GEESHA'S SIGNATURE Loyalty Banner / 5+1 Stamp Card (Compact on mobile, never truncates text) */}
              {orderingEnabled && (
                <section
                  aria-label={lang === 'ar' ? 'ولاء قيشا سيجنتشر' : "GEESHA'S SIGNATURE Loyalty"}
                  className={`rounded-2xl border transition-colors ${
                    loyaltyMember && loyaltyMember.freeCupsAvailable > 0
                      ? 'bg-emerald-50/75 border-emerald-300'
                      : 'bg-white border-[#E6E6E8]'
                  }`}
                >
                  {loyaltyMember ? (
                    <>
                      {/* Compact summary on mobile */}
                      <div className="sm:hidden flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <button
                          type="button"
                          onClick={() => setLoyaltyMobileExpanded((prev) => !prev)}
                          aria-expanded={loyaltyMobileExpanded || loyaltyMember.freeCupsAvailable > 0}
                          className="flex items-center gap-2 min-w-0 text-start cursor-pointer flex-1"
                        >
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              loyaltyMember.freeCupsAvailable > 0
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#111113] text-white'
                            }`}
                          >
                            {loyaltyMember.freeCupsAvailable > 0 ? (
                              <Gift className="w-4 h-4" />
                            ) : (
                              <Award className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#111113] leading-snug">
                              {loyaltyMember.freeCupsAvailable > 0
                                ? lang === 'ar'
                                  ? `لديك ${loyaltyMember.freeCupsAvailable} قيشا سيجنتشر مجاني جاهز!`
                                  : `${loyaltyMember.freeCupsAvailable} FREE GEESHA'S SIGNATURE Ready!`
                                : lang === 'ar'
                                ? `أهلاً ${loyaltyMember.name || 'بك'} · ${loyaltyMember.stamps}/5 أختام`
                                : `Hi ${loyaltyMember.name || 'there'} · ${loyaltyMember.stamps}/5 stamps`}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLoyaltyMobileExpanded((prev) => !prev)}
                          aria-label={
                            loyaltyMobileExpanded
                              ? lang === 'ar'
                                ? 'إخفاء بطاقة الولاء'
                                : 'Collapse loyalty card'
                              : lang === 'ar'
                              ? 'عرض بطاقة الولاء'
                              : 'Expand loyalty card'
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#111113] bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg cursor-pointer shrink-0"
                        >
                          <span>{lang === 'ar' ? 'الأختام' : 'Stamps'}</span>
                          {loyaltyMobileExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div
                        className={`${
                          loyaltyMobileExpanded || loyaltyMember.freeCupsAvailable > 0
                            ? 'block border-t sm:border-t-0 border-[#E6E6E8]'
                            : 'hidden sm:block'
                        } p-4 sm:p-5 space-y-3.5`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl hidden sm:flex items-center justify-center shrink-0 ${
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
                                    ? `أهلاً ${loyaltyMember.name || 'بك'}`
                                    : `Welcome${loyaltyMember.name ? `, ${loyaltyMember.name}` : ''}`}
                                </span>
                                <bdi
                                  dir="ltr"
                                  className="font-mono-num text-xs font-semibold text-[#3F3F46] bg-[#F4F4F5] px-2 py-0.5 rounded-md"
                                >
                                  {maskSaudiPhone(loyaltyMember.phone)}
                                </bdi>
                              </div>
                              <p className="text-xs text-[#3F3F46] mt-0.5 leading-snug">
                                {lang === 'ar'
                                  ? 'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا'
                                  : "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE"}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleLoyaltyLogout()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#3F3F46] hover:text-[#111113] bg-[#FAFAFA] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer shrink-0"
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
                                    : 'bg-[#FAFAFA] text-[#52525B] border-dashed border-[#D4D4D8]'
                                }`}
                              >
                                {earned ? (
                                  <Check className="w-4 h-4" />
                                ) : (
                                  <bdi dir="ltr" className="font-mono-num text-xs font-bold">
                                    {idx + 1}
                                  </bdi>
                                )}
                                <span className="text-[11px] font-semibold leading-none">
                                  {lang === 'ar' ? 'ختم' : 'Stamp'}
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
                            <span className="text-[11px] font-bold leading-none">
                              {lang === 'ar' ? '6 مجاني' : '6th Free'}
                            </span>
                          </div>
                        </div>

                        {loyaltyMember.freeCupsAvailable > 0 ? (
                          <div className="rounded-xl bg-emerald-600 text-white px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 flex-wrap">
                            <span>
                              {lang === 'ar'
                                ? loyaltyMember.freeCupsAvailable === 1
                                  ? 'مبروك! لديك قيشا سيجنتشر مجاني جاهز للاستخدام — أضف قيشا سيجنتشر للسلة وفعّل المكافأة عند الطلب.'
                                  : `مبروك! لديك ${loyaltyMember.freeCupsAvailable} قيشا سيجنتشر مجانية — أضف قيشا سيجنتشر للسلة لاستخدام مكافأتك.`
                                : loyaltyMember.freeCupsAvailable === 1
                                ? "Congrats! You have 1 FREE GEESHA'S SIGNATURE — add GEESHA'S SIGNATURE to your cart to redeem it."
                                : `Congrats! You have ${loyaltyMember.freeCupsAvailable} FREE GEESHA'S SIGNATURE rewards ready to redeem!`}
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs text-[#27272A] flex items-center justify-between gap-2 flex-wrap">
                            <span>
                              {lang === 'ar'
                                ? `رصيدك الحالي: ${loyaltyMember.stamps} من 5 أختام · باقي ${
                                    5 - loyaltyMember.stamps
                                  } من قيشا سيجنتشر للحصول على السادس مجانًا.`
                                : `Progress: ${loyaltyMember.stamps}/5 stamps · ${
                                    5 - loyaltyMember.stamps
                                  } more GEESHA'S SIGNATURE until your 6th is FREE.`}
                            </span>
                            <span className="text-xs text-[#52525B]">
                              {lang === 'ar'
                                ? 'تُضاف الأختام تلقائيًا عند تأكيد تسليم الطلب'
                                : 'Stamps credited automatically when pickup is confirmed'}
                            </span>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="px-3.5 py-2.5 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-[#111113] text-white flex items-center justify-center shrink-0">
                          <Award className="w-4 h-4 sm:w-5 sm:h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-[#111113] leading-snug">
                            {lang === 'ar'
                              ? 'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا'
                              : "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE"}
                          </div>
                          <p className="hidden sm:block text-xs text-[#3F3F46] mt-0.5 leading-relaxed">
                            {lang === 'ar'
                              ? 'سجّل برقم جوالك لتجميع أختام قيشا سيجنتشر تلقائيًا مع كل طلب مكتمل.'
                              : "Sign in with your mobile number to earn automatic GEESHA'S SIGNATURE stamps."}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setLoyaltyAuthOpen(true)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold rounded-lg sm:rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'دخول للولاء' : 'Loyalty Sign In'}</span>
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>

            <div
              ref={menuResultsRef}
              id="menu-results"
              className="space-y-8 sm:space-y-10 scroll-mt-24 md:scroll-mt-36"
            >
            {categoriesToRender.map((category, categoryIndex) => {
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
                  <section key={category.id} className="space-y-4 scroll-mt-24 md:scroll-mt-36">
                    <div className="flex items-baseline justify-between gap-3 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                        {catSub && <p className="text-xs sm:text-sm text-[#3F3F46] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-[#52525B] tabular-nums shrink-0 whitespace-nowrap">
                        <bdi dir="ltr" className="font-mono-num font-semibold">
                          {filteredSauces.length}
                        </bdi>
                        <span>
                          {lang === 'ar'
                            ? filteredSauces.length >= 3 && filteredSauces.length <= 10
                              ? 'أصناف'
                              : 'صنف'
                            : filteredSauces.length === 1
                            ? 'item'
                            : 'items'}
                        </span>
                      </span>
                    </div>

                    {filteredSauces.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {filteredSauces.map((sauce) => {
                          const meta = SAUCE_INGREDIENTS_META[sauce.id];
                          const sauceAllergen = SAUCE_ALLERGENS_META[sauce.id];
                          const sauceImg =
                            (sauce.imageUrl && sauce.imageUrl.trim()) ||
                            DEFAULT_SAUCE_IMAGES[sauce.id] ||
                            '';
                          const primary = formatDisplayName(
                            stripSizeParens(lang === 'ar' ? sauce.nameAr : sauce.nameEn)
                          );

                          return (
                            <article
                              key={sauce.id}
                              className="bg-white border border-[#E6E6E8] rounded-xl p-4 flex flex-col justify-between gap-3"
                            >
                              <div className="flex items-start gap-3.5">
                                {sauceImg && (
                                  <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] aspect-square rounded-xl overflow-hidden bg-[#EAE4DA] border border-[#E6E6E8] shrink-0">
                                    <img
                                      src={sauceImg}
                                      alt={primary}
                                      width={600}
                                      height={600}
                                      loading="lazy"
                                      decoding="async"
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-start justify-between gap-2">
                                    <h3 className="text-base font-bold text-[#111113] leading-snug min-w-0">
                                      {primary}
                                    </h3>
                                    <span className="font-mono-num text-xs text-[#3F3F46] whitespace-nowrap shrink-0 inline-flex items-center gap-1">
                                      <bdi dir="ltr">60</bdi>
                                      <span>{t(lang, 'ml')}</span>
                                    </span>
                                  </div>

                                  {meta && (
                                    <p className="text-[13px] sm:text-sm text-[#27272A] mt-1.5 leading-relaxed">
                                      {lang === 'ar' ? meta.ar : meta.en}
                                    </p>
                                  )}

                                  {sauceAllergen && (
                                    <div
                                      data-nosnippet
                                      className="mt-2 flex items-start gap-1.5 text-xs text-[#27272A] leading-relaxed"
                                    >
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
                              </div>

                              <div className="pt-2.5 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                {(() => {
                                  const sp = resolveItemPricing(
                                    sauce.price ?? defaultToppingPrice,
                                    promoBoard
                                  );
                                  return (
                                    <div className="flex flex-col">
                                      <span className="font-mono-num text-base font-bold text-[#111113] inline-flex items-baseline gap-2">
                                        {sp.isDiscounted && (
                                          <bdi
                                            dir="ltr"
                                            className="text-sm sm:text-base font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                                          >
                                            {formatSar(sp.originalPrice)}
                                          </bdi>
                                        )}
                                        <span className="inline-flex items-center gap-1">
                                          <bdi dir="ltr">{formatSar(sp.finalPrice)}</bdi>
                                          <SaudiRiyalSymbol className="h-[0.82em] w-auto text-[#5C5C62]" />
                                        </span>
                                      </span>
                                      {sp.isDiscounted && (
                                        <span className="text-[11px] font-bold text-emerald-700 leading-snug">
                                          {lang === 'ar'
                                            ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${sp.discountPercent}%`
                                            : `${LAUNCH_CAMPAIGN_LABEL.en} · ${sp.discountPercent}% OFF`}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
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
                                    {lang === 'ar' ? 'صلصة' : 'Sauce'}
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

              const catTitle = formatTabLabel(
                lang === 'ar' ? category.nameAr : category.nameEn,
                lang
              );
              const catSub = formatMenuDescription(
                lang === 'ar' ? category.subtitleAr : category.subtitleEn,
                lang,
                category.id
              );

              // 2. GEESHA'S SIGNATURE SECTION — Featured Official Photo + Live Interactive Choice Preview
              if (category.id === 'cat_signature' && catProducts.length === 1) {
                const sig = catProducts[0];
                const sigPhoto = resolveProductPhoto(sig);
                const sigTitle = SIGNATURE_BILINGUAL_TITLE;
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

                const sigPricing =
                  sig.price !== null
                    ? resolveItemPricing(sig.price, promoBoard, { isSignatureCup: true })
                    : null;

                return (
                  <section key={category.id} className="space-y-4 scroll-mt-24 md:scroll-mt-36">
                    <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-[#111113]">
                          {SIGNATURE_BILINGUAL_TITLE}
                        </h2>
                        {catSub && <p className="text-xs sm:text-sm text-[#3F3F46] mt-0.5">{catSub}</p>}
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-[#52525B] tabular-nums shrink-0 whitespace-nowrap">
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

                    <article
                      onClick={() => setSelectedProduct(sig)}
                      className={`group bg-white border-2 border-[#111113] rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 transition-colors cursor-pointer ${
                        !sig.available ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="md:col-span-5 relative aspect-[4/5] w-full bg-[#EAE4DA] overflow-hidden">
                        <ProductImage
                          src={activeCardPhotoSrc}
                          alt={
                            lang === 'ar'
                              ? `قيشا سيجنتشر | GEESHA'S SIGNATURE من فود ترك قيشا بايتز Geesha's Bite — ${
                                  comboCaption || 'مشروب بارد 700 مل مع صحن مقرمش'
                                }`
                              : `GEESHA'S SIGNATURE | قيشا سيجنتشر by Geesha's Bite (geeshabite) Food Truck — ${
                                  comboCaption || '700 ml chilled drink and crispy bowl'
                                }`
                          }
                          lang={lang}
                          priority={categoryIndex === 0}
                          sizesPreset="card"
                          className="w-full h-full"
                        />
                        {comboCaption && (
                          <div className="absolute bottom-3 inset-x-3 flex items-center justify-center pointer-events-none">
                            <span className="px-3 py-1.5 rounded-lg bg-[#111113]/90 backdrop-blur-sm text-white text-xs font-semibold truncate max-w-full shadow-sm">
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
                            <div className="min-w-0 space-y-1">
                              <h3 className="text-xl sm:text-2xl font-bold text-[#111113] leading-tight">
                                {sigTitle}
                              </h3>
                              {sigPricing?.isDiscounted && (
                                <div className="text-xs font-bold text-emerald-700 leading-snug">
                                  {lang === 'ar'
                                    ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${sigPricing.discountPercent}%`
                                    : `${LAUNCH_CAMPAIGN_LABEL.en} · ${sigPricing.discountPercent}% OFF`}
                                </div>
                              )}
                            </div>
                            {sigPricing && (
                              <div className="px-3.5 py-2 bg-[#111113] text-white rounded-xl font-mono-num font-bold shrink-0 leading-none inline-flex items-baseline gap-2.5">
                                {sigPricing.isDiscounted && (
                                  <bdi
                                    dir="ltr"
                                    className="text-base sm:text-lg font-medium text-red-300 line-through decoration-red-300/80 decoration-[1px] px-0.5"
                                  >
                                    {formatSar(sigPricing.originalPrice)}
                                  </bdi>
                                )}
                                <span className="text-xl inline-flex items-center gap-1.5">
                                  <bdi dir="ltr">{formatSar(sigPricing.finalPrice)}</bdi>
                                  <SaudiRiyalSymbol className="h-[0.75em] w-auto text-white/90" />
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="text-xs sm:text-sm font-medium text-[#111113] tabular-nums flex items-center flex-wrap gap-1.5">
                            <span className="inline-flex items-center gap-1">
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
                              <div
                                data-nosnippet
                                className="pt-1.5 flex items-start gap-1.5 text-xs sm:text-[13px] text-[#27272A] leading-relaxed"
                              >
                                <AlertCircle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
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
                              {lang === 'ar' ? 'إضافة صلصة (' : 'Extra sauce ('}
                            </span>
                            <bdi dir="ltr" className="font-mono-num">
                              60
                            </bdi>
                            <span>{t(lang, 'ml')}):</span>{' '}
                            {defaultSaucePriceInfo.isDiscounted && (
                              <bdi
                                dir="ltr"
                                className="font-mono-num text-xs font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                              >
                                {formatSar(defaultSaucePriceInfo.originalPrice)}
                              </bdi>
                            )}
                            <bdi dir="ltr" className="font-mono-num font-semibold text-[#111113]">
                              {formatSar(defaultSaucePriceInfo.finalPrice)}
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
                <section key={category.id} className="space-y-4 scroll-mt-24 md:scroll-mt-36">
                  <div className="flex items-baseline justify-between gap-2 pb-2.5 border-b border-[#E6E6E8]">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-[#111113]">{catTitle}</h2>
                      {catSub && <p className="text-xs sm:text-sm text-[#3F3F46] mt-0.5">{catSub}</p>}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-[#52525B] tabular-nums shrink-0 whitespace-nowrap">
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
                    {catProducts.map((product, productIdx) => {
                      const photo = resolveProductPhoto(product);
                      const title = formatDisplayName(
                        lang === 'ar' ? product.nameAr : product.nameEn
                      );
                      const description = formatMenuDescription(
                        lang === 'ar' ? product.descriptionAr : product.descriptionEn,
                        lang,
                        product.id
                      );
                      const allergen = resolveProductAllergens(product);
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
                          {/* Unified 4:5 Portrait Product Photo — Complete Cup/Dish from Lid to Base */}
                          <div className="relative aspect-[4/5] w-full bg-[#EAE4DA] overflow-hidden shrink-0">
                            <ProductImage
                              src={photo.src}
                              alt={resolveProductImageAlt(product, title, lang)}
                              isPlaceholder={photo.isPlaceholder}
                              lang={lang}
                              priority={categoryIndex === 0 && productIdx === 0}
                              sizesPreset="card"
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
                                  <span className="font-mono-num text-xs font-medium text-[#3F3F46] whitespace-nowrap shrink-0 mt-0.5">
                                    {singlePortion}
                                  </span>
                                )}
                              </div>

                              {description && (
                                <p className="text-sm text-[#27272A] mt-2 line-clamp-3 leading-relaxed">
                                  {description}
                                </p>
                              )}

                              {hasFlavorChoice && (
                                <p className="text-xs sm:text-sm text-[#111113] font-medium mt-2">
                                  <span className="text-[#52525B] font-normal me-1">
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
                                <div
                                  data-nosnippet
                                  className="mt-2.5 flex items-start gap-1.5 text-xs sm:text-[13px] text-[#27272A] leading-relaxed"
                                >
                                  <AlertCircle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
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
                              (() => {
                                const smallP = resolveItemPricing(product.price ?? 0, promoBoard, {
                                  isSignatureCup: product.id === SIGNATURE_PRODUCT_ID,
                                });
                                const largeP = resolveItemPricing(
                                  product.largePrice ?? product.price ?? 0,
                                  promoBoard,
                                  { isSignatureCup: product.id === SIGNATURE_PRODUCT_ID }
                                );
                                return (
                                  <div className="pt-3 border-t border-[#F2F2F4] space-y-2">
                                    {smallP.isDiscounted && (
                                      <div className="text-[11px] font-bold text-emerald-700 leading-snug">
                                        {lang === 'ar'
                                          ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${smallP.discountPercent}%`
                                          : `${LAUNCH_CAMPAIGN_LABEL.en} · ${smallP.discountPercent}% OFF`}
                                      </div>
                                    )}
                                    <div className="grid grid-cols-2 gap-2.5">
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
                                        <div className="font-mono-num text-base font-bold mt-0.5 inline-flex items-baseline gap-2 flex-wrap">
                                          {smallP.isDiscounted && (
                                            <bdi
                                              dir="ltr"
                                              className="text-sm sm:text-base font-medium text-red-600/90 group-hover/size:text-red-300 line-through decoration-red-600/75 group-hover/size:decoration-red-300/80 decoration-[1px] px-0.5"
                                            >
                                              {formatSar(smallP.originalPrice)}
                                            </bdi>
                                          )}
                                          <span className="inline-flex items-center gap-1">
                                            <bdi dir="ltr">{formatSar(smallP.finalPrice)}</bdi>
                                            <SaudiRiyalSymbol className="h-[0.8em] w-auto opacity-80" />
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
                                        <div className="font-mono-num text-base font-bold mt-0.5 inline-flex items-baseline gap-2 flex-wrap">
                                          {largeP.isDiscounted && (
                                            <bdi
                                              dir="ltr"
                                              className="text-sm sm:text-base font-medium text-red-600/90 group-hover/size:text-red-300 line-through decoration-red-600/75 group-hover/size:decoration-red-300/80 decoration-[1px] px-0.5"
                                            >
                                              {formatSar(largeP.originalPrice)}
                                            </bdi>
                                          )}
                                          <span className="inline-flex items-center gap-1">
                                            <bdi dir="ltr">{formatSar(largeP.finalPrice)}</bdi>
                                            <SaudiRiyalSymbol className="h-[0.8em] w-auto opacity-80" />
                                          </span>
                                        </div>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })()
                            ) : (
                              <div className="pt-3 border-t border-[#F2F2F4] flex items-center justify-between gap-2">
                                {product.price !== null ? (
                                  (() => {
                                    const singleP = resolveItemPricing(product.price, promoBoard, {
                                      isSignatureCup: product.id === SIGNATURE_PRODUCT_ID,
                                    });
                                    return (
                                      <div className="flex flex-col">
                                        <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-baseline gap-2">
                                          {singleP.isDiscounted && (
                                            <bdi
                                              dir="ltr"
                                              className="text-base sm:text-lg font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                                            >
                                              {formatSar(singleP.originalPrice)}
                                            </bdi>
                                          )}
                                          <span className="inline-flex items-center gap-1">
                                            <bdi dir="ltr">{formatSar(singleP.finalPrice)}</bdi>
                                            <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#5C5C62]" />
                                          </span>
                                        </div>
                                        {singleP.isDiscounted && (
                                          <span className="text-[11px] font-bold text-emerald-700 leading-snug">
                                            {lang === 'ar'
                                              ? `${LAUNCH_CAMPAIGN_LABEL.ar} · خصم ${singleP.discountPercent}%`
                                              : `${LAUNCH_CAMPAIGN_LABEL.en} · ${singleP.discountPercent}% OFF`}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()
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

            </div>

            {filteredProducts.length === 0 &&
              (isSearching
                ? filteredSauces.length === 0
                : activeCategoryId !== 'cat_toppings' || filteredSauces.length === 0) && (
                <div className="bg-white border border-[#E6E6E8] rounded-xl p-8 text-center">
                  <p className="text-sm text-[#3F3F46]">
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
                  <p className="text-xs sm:text-sm text-[#27272A] mt-1">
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

              <div className="pt-3 border-t border-[#F0F0F2] space-y-1 text-xs sm:text-sm text-[#27272A] leading-relaxed">
                <p>
                  {lang === 'ar'
                    ? 'قد تحتوي بعض المنتجات على آثار من مسببات الحساسية نتيجة التحضير في بيئة مشتركة. يرجى إبلاغنا مسبقاً في حال وجود أي حساسية غذائية قبل الطلب عبر الملاحظات أو التواصل المباشر أدناه.'
                    : 'Some items may contain traces of allergens due to preparation in a shared kitchen environment. Please inform us in advance of any food allergies via order notes or our contact details below.'}
                </p>
                <p className="font-semibold text-[#111113] pt-0.5">
                  {lang === 'ar' ? 'سلامتكم تهمّنا!' : 'Your safety matters to us!'}
                </p>
              </div>
            </section>

            {/* Contact, Location, Working Hours, Maps & Social Section */}
            <section
              id="contact-info"
              className="bg-white border border-[#E6E6E8] rounded-2xl p-5 sm:p-6 space-y-4 scroll-mt-24 md:scroll-mt-36"
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#F0F0F2]">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#111113]">
                    {lang === 'ar'
                      ? 'الموقع وساعات العمل والتواصل'
                      : 'Location, Hours & Contact'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#3F3F46] mt-0.5">
                    {lang === 'ar'
                      ? 'نسعد بزيارتكم واستقبال ملاحظاتكم أو استفسارات الحساسية الغذائية.'
                      : 'Visit our food truck or reach out for orders and food allergy inquiries.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
                {/* Location & Google Maps Directions */}
                {(locationText || mapsUrl) && (
                  <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                    <div className="flex items-center gap-2 font-bold text-[#111113]">
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span>{lang === 'ar' ? 'موقع الفود ترك' : 'Food Truck Location'}</span>
                    </div>
                    {locationText ? (
                      <p className="text-[#27272A] leading-relaxed">{locationText}</p>
                    ) : (
                      <p className="text-[#27272A] leading-relaxed">
                        {lang === 'ar'
                          ? 'اضغط أدناه لفتح موقع فود ترك قيشا بايتز مباشرة في خرائط قوقل.'
                          : "Tap below to open Geesha's Bite food truck location directly in Google Maps."}
                      </p>
                    )}
                    {mapsUrl && (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold rounded-lg transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'ar' ? 'الاتجاهات عبر خرائط قوقل' : 'Directions on Google Maps'}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                  </div>
                )}

                {/* Working Hours */}
                <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-[#111113]">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>{lang === 'ar' ? 'ساعات العمل' : 'Working Hours'}</span>
                  </div>
                  <p className="text-[#27272A] leading-relaxed">
                    {workingHoursText ||
                      (lang === 'ar'
                        ? 'يوميًا 4:30 عصرًا – 6:30 صباحًا'
                        : 'Daily 4:30 PM – 6:30 AM')}
                  </p>
                </div>

                {/* Phone & WhatsApp */}
                {(contactPhone || whatsappHref) && (
                  <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] p-4 space-y-2">
                    <div className="flex items-center gap-2 font-bold text-[#111113]">
                      <Phone className="w-4 h-4 shrink-0" />
                      <span>{lang === 'ar' ? 'الهاتف والواتساب' : 'Phone & WhatsApp'}</span>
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

              {hasSocialLinks && (
                <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[#3F3F46] me-1">
                    {lang === 'ar' ? 'حساباتنا:' : 'Follow us:'}
                  </span>
                  {instagramHandle && (
                    <a
                      href={`https://www.instagram.com/${encodeURIComponent(instagramHandle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] font-semibold text-[#111113] transition-colors"
                    >
                      <span>{lang === 'ar' ? 'إنستغرام' : 'Instagram'}</span>
                      <bdi dir="ltr" className="text-[#52525B]">
                        @{instagramHandle}
                      </bdi>
                    </a>
                  )}
                  {tiktokHandle && (
                    <a
                      href={`https://www.tiktok.com/@${encodeURIComponent(tiktokHandle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] font-semibold text-[#111113] transition-colors"
                    >
                      <span>{lang === 'ar' ? 'تيك توك' : 'TikTok'}</span>
                      <bdi dir="ltr" className="text-[#52525B]">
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
                      <bdi dir="ltr" className="text-[#52525B]">
                        @{snapchatHandle}
                      </bdi>
                    </a>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Clean Menu Footer */}
      <footer
        className={`pt-6 px-4 text-center text-xs text-[#3F3F46] border-t border-[#ECECEE] bg-white space-y-2 ${
          hasBothBottomBars ? 'pb-44' : hasAnyBottomBar ? 'pb-28' : 'pb-10'
        }`}
      >
        <div className="font-bold text-sm text-[#111113]">{t(lang, 'brandFull')}</div>
        <div className="inline-flex items-center justify-center flex-wrap gap-1.5 text-xs font-semibold text-[#111113]">
          <Clock className="w-3.5 h-3.5 shrink-0 text-[#52525B]" />
          <span>
            {workingHoursText ||
              (lang === 'ar'
                ? 'يوميًا 4:30 عصرًا – 6:30 صباحًا'
                : 'Daily 4:30 PM – 6:30 AM')}
          </span>
        </div>
        <div>
          {lang === 'ar'
            ? 'اطلب إلكترونياً واستلم من الشباك · جميع الأسعار بالريال السعودي'
            : 'Order online for truck pickup · All prices in SAR'}
        </div>
        <div className="flex items-center justify-center flex-wrap gap-x-4 gap-y-1.5 pt-1">
          {contactPhone && (
            <a
              href={`tel:${contactPhone.replace(/\s+/g, '')}`}
              className="font-mono-num font-semibold text-[#111113] hover:underline"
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
              className="text-[#111113] font-semibold hover:underline"
            >
              {lang === 'ar' ? 'خرائط قوقل' : 'Google Maps'}
            </a>
          )}
          {instagramHandle && (
            <a
              href={`https://www.instagram.com/${encodeURIComponent(instagramHandle)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#111113] font-semibold hover:underline"
            >
              {lang === 'ar' ? 'إنستغرام' : 'Instagram'}
            </a>
          )}
          {tiktokHandle && (
            <a
              href={`https://www.tiktok.com/@${encodeURIComponent(tiktokHandle)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#111113] font-semibold hover:underline"
            >
              {lang === 'ar' ? 'تيك توك' : 'TikTok'}
            </a>
          )}
          {snapchatHandle && (
            <a
              href={`https://www.snapchat.com/add/${encodeURIComponent(snapchatHandle)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#111113] font-semibold hover:underline"
            >
              {lang === 'ar' ? 'سناب شات' : 'Snapchat'}
            </a>
          )}
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="inline-flex items-center gap-1 font-semibold text-[#111113] underline underline-offset-4 hover:opacity-75 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'ar' ? 'سياسة الخصوصية والشروط' : 'Privacy Policy & Terms'}</span>
          </button>
        </div>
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
                  <bdi dir="ltr">{formatSar(cartTotal)}</bdi>
                  <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Smart Buzzer Full-Attention Ready Alert Modal (Persistent — never auto-dismisses, stays above drawer) */}
      {orderingEnabled && readyAlertOpen && activeReceipt && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overscroll-contain"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="ready-alert-modal-title"
        >
          <div className="relative w-full max-w-md bg-emerald-600 text-white rounded-3xl p-6 sm:p-8 text-center shadow-2xl border-2 border-emerald-200/80 space-y-5">
            <button
              type="button"
              onClick={handleDismissReadyAlert}
              aria-label={lang === 'ar' ? 'إغلاق التنبيه' : 'Close alert'}
              className="absolute top-4 end-4 w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex justify-center pt-1">
              <div className="w-20 h-20 rounded-full bg-white/20 flex items-center justify-center ring-8 ring-white/25 animate-pulse">
                <BellRing className="w-10 h-10 text-white animate-bounce" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                {lang === 'ar' ? 'قيشا بايتز · تنبيه جاهزية الطلب' : "GEESHA'S BITE · ORDER READY"}
              </div>
              <h2
                id="ready-alert-modal-title"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight"
              >
                {lang === 'ar' ? 'طلبك جاهز للاستلام 🎉' : 'Your Order is Ready! 🎉'}
              </h2>
              <p className="text-sm sm:text-base font-medium text-emerald-50">
                {lang === 'ar'
                  ? `تفضّل يا ${activeReceipt.order.customerName} إلى شباك الاستلام`
                  : `${activeReceipt.order.customerName}, please head to the pickup window`}
              </p>
            </div>

            <div className="bg-white text-[#111113] rounded-2xl py-4 px-5 shadow-inner">
              <div className="text-xs font-semibold text-[#5C5C62]">
                {lang === 'ar' ? 'رقم طلبك' : 'Order Number'}
              </div>
              <div className="mt-1">
                <bdi
                  dir="ltr"
                  className="font-mono-num text-5xl sm:text-6xl font-extrabold tracking-tight text-emerald-700 inline-block"
                >
                  #{activeReceipt.order.orderNumber}
                </bdi>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={handleViewReceiptFromReadyAlert}
                className="w-full py-3.5 px-5 bg-white text-emerald-800 hover:bg-emerald-50 text-sm sm:text-base font-extrabold rounded-xl shadow-sm transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Receipt className="w-4 h-4 shrink-0" />
                <span>{lang === 'ar' ? 'عرض الإيصال' : 'View Receipt'}</span>
              </button>
              <button
                type="button"
                onClick={handleDismissReadyAlert}
                className="w-full py-3 px-5 bg-emerald-800/80 hover:bg-emerald-900 text-white border border-white/25 text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                {lang === 'ar' ? 'إغلاق التنبيه · متجه للاستلام' : 'Close Alert · Heading to Pickup'}
              </button>
              <button
                type="button"
                onClick={() => playCustomerTestChime()}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-100 hover:text-white pt-1 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lang === 'ar' ? 'إعادة تشغيل صوت التنبيه' : 'Replay Alert Sound'}</span>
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
        promoBoard={promoBoard}
        lang={lang}
        orderingEnabled={orderingEnabled}
        zIndexClass={editingCartItem ? 'z-[60]' : 'z-50'}
        initialSize={
          editingCartItem && (editingCartItem.size === 'small' || editingCartItem.size === 'large')
            ? editingCartItem.size
            : undefined
        }
        initialCupId={
          editingCartItem?.cupChoice?.id ??
          (selectedProduct?.id === 'prod_signature' ? sigPreviewCupId || undefined : undefined)
        }
        initialBowlId={
          editingCartItem?.bowlChoice?.id ??
          (selectedProduct?.id === 'prod_signature' ? sigPreviewBowlId || undefined : undefined)
        }
        initialSauceIds={editingCartItem?.extraSauces?.map((s) => s.id)}
        initialQuantity={editingCartItem?.quantity}
        submitLabel={
          editingCartItem
            ? lang === 'ar'
              ? 'حفظ التعديل'
              : 'Save Changes'
            : undefined
        }
        onAddToCart={editingCartItem ? handleSaveEditedCartItem : handleAddToCart}
        onClose={() => {
          setSelectedProduct(null);
          setEditingCartItem(null);
        }}
      />

      {/* Slide-Over Cart, Checkout & Live Receipt Drawer */}
      {orderingEnabled && (
        <OrderCartDrawer
          open={cartOpen}
          lang={lang}
          cart={effectiveCart}
          promoBoard={promoBoard}
          activeReceipt={activeReceipt}
          initialViewMode={cartDrawerMode}
          alertsActivated={alertsActivated}
          onAlertsActivated={() => setAlertsActivated(true)}
          loyaltyMember={loyaltyMember}
          onLoyaltyMemberUpdated={setLoyaltyMember}
          onOpenLoyaltyAuth={() => {
            setCartOpen(false);
            setLoyaltyAuthOpen(true);
          }}
          onClose={() => setCartOpen(false)}
          onEditItem={handleOpenEditCartItem}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOrderSubmitted={(receipt) => {
            alertedReadyOrderIdRef.current = null;
            restoredOrderIdOnMountRef.current = null;
            restoredStatusOnMountRef.current = null;
            initialMountSyncDoneRef.current = true;
            lastObservedStatusRef.current = {
              orderId: receipt.order.id,
              status: receipt.order.status,
            };
            setActiveReceipt(receipt);
            try {
              const serialized = JSON.stringify(receipt);
              window.localStorage.setItem(ACTIVE_RECEIPT_KEY, serialized);
              window.sessionStorage.setItem(ACTIVE_RECEIPT_KEY, serialized);
            } catch {
              // Ignore storage restrictions
            }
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
            lastObservedStatusRef.current = null;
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
          onOpenPrivacy={() => setPrivacyOpen(true)}
          onClose={() => setLoyaltyAuthOpen(false)}
        />
      )}

      {/* Privacy Policy & Terms Modal */}
      <PrivacyTermsModal
        open={privacyOpen}
        lang={lang}
        contactPhone={contactPhone}
        onClose={() => setPrivacyOpen(false)}
      />
    </div>
  );
}

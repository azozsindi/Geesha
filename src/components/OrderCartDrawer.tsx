import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Award,
  BellRing,
  CheckCircle2,
  Clock,
  Gift,
  Minus,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Share,
  ShoppingBag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CreateOrderItemInput,
  Language,
  LoyaltyMemberProfile,
  OrderStatus,
  PromoBoardConfig,
  SubmittedOrderReceipt,
} from '../types/menu';
import { fetchOrderTrackingStatus, submitCustomerOrder } from '../lib/orderService';
import { playCustomerTestChime, unlockAudioAlerts } from '../lib/alertSound';
import {
  getPushCapabilities,
  requestNotificationPermissionIfNeeded,
  subscribeOrderToPush,
  type PushSubscribeOutcome,
} from '../lib/pushClient';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';
import {
  formatDisplayName,
  formatFoodSizeLabel,
  maskSaudiPhone,
  normalizeCampaignLabel,
  normalizeSaudiPhone,
} from '../lib/formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  formatSar,
  getActiveLaunchDiscountPercent,
  roundSar,
} from '../lib/pricing';

interface OrderCartDrawerProps {
  open: boolean;
  lang: Language;
  cart: CartItem[];
  promoBoard?: PromoBoardConfig | null;
  activeReceipt: SubmittedOrderReceipt | null;
  initialViewMode?: 'cart' | 'receipt';
  alertsActivated?: boolean;
  onAlertsActivated?: () => void;
  loyaltyMember?: LoyaltyMemberProfile | null;
  onLoyaltyMemberUpdated?: (member: LoyaltyMemberProfile) => void;
  onOpenLoyaltyAuth?: () => void;
  onClose: () => void;
  onEditItem?: (item: CartItem) => void;
  onUpdateQty: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onClearCart: () => void;
  onOrderSubmitted: (receipt: SubmittedOrderReceipt) => void;
  onReceiptStatusUpdated: (status: OrderStatus) => void;
  onStartNewOrder: () => void;
  onDismissReceipt: () => void;
}

function getStatusInfo(status: OrderStatus, lang: Language): { label: string; hint: string } {
  switch (status) {
    case 'new':
      return {
        label: lang === 'ar' ? 'تم استلام طلبك' : 'Order Received',
        hint:
          lang === 'ar'
            ? 'وصل طلبك إلى الكاشير وبانتظار بدء التحضير.'
            : 'Your order has reached our team and is queued for prep.',
      };
    case 'preparing':
      return {
        label: lang === 'ar' ? 'جاري التحضير الآن' : 'Preparing Now',
        hint:
          lang === 'ar'
            ? 'فريق قيشا بايتز يحضّر طلبك طازجاً الآن.'
            : "Geesha's Bite is freshly preparing your order now.",
      };
    case 'ready':
      return {
        label: lang === 'ar' ? 'طلبك جاهز للاستلام!' : 'Ready for Pickup!',
        hint:
          lang === 'ar'
            ? 'تفضّل إلى شباك الاستلام مع رقم طلبك.'
            : 'Please head to the pickup window with your order number.',
      };
    case 'completed':
      return {
        label: lang === 'ar' ? 'تم التسليم — بالعافية!' : 'Picked Up — Enjoy!',
        hint:
          lang === 'ar'
            ? 'شكراً لزيارتكم قيشا بايتز.'
            : "Thank you for visiting Geesha's Bite.",
      };
    case 'cancelled':
      return {
        label: lang === 'ar' ? 'تم إلغاء الطلب' : 'Order Cancelled',
        hint:
          lang === 'ar'
            ? 'يرجى مراجعة الكاشير للمساعدة.'
            : 'Please check with the cashier window if you need assistance.',
      };
  }
}

export function OrderCartDrawer({
  open,
  lang,
  cart,
  promoBoard = null,
  activeReceipt,
  initialViewMode = 'cart',
  alertsActivated = false,
  onAlertsActivated,
  loyaltyMember = null,
  onLoyaltyMemberUpdated,
  onOpenLoyaltyAuth,
  onClose,
  onEditItem,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderSubmitted,
  onReceiptStatusUpdated,
  onStartNewOrder,
  onDismissReceipt,
}: OrderCartDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [redeemFreeCup, setRedeemFreeCup] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<'name' | 'phone' | 'general' | null>(null);
  const [pushState, setPushState] = useState<PushSubscribeOutcome | 'idle' | 'subscribing'>('idle');
  const [localAlertsTested, setLocalAlertsTested] = useState(false);
  const [viewMode, setViewMode] = useState<'cart' | 'receipt'>(initialViewMode);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const nameFieldRef = useRef<HTMLDivElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const phoneFieldRef = useRef<HTMLDivElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(open);
  useEscapeKey(open, onClose);

  // Auto-sync verified loyalty member phone & saved name into checkout form
  useEffect(() => {
    if (!loyaltyMember) {
      setRedeemFreeCup(false);
      return;
    }
    setCustomerPhone(loyaltyMember.phone);
    if (loyaltyMember.name && !customerName.trim()) {
      setCustomerName(loyaltyMember.name);
    }
  }, [loyaltyMember]);

  // Sync viewMode when drawer opens (always honor 'receipt' mode when opened from "My Orders")
  useEffect(() => {
    if (!open) return;
    if (initialViewMode === 'receipt') {
      setViewMode('receipt');
    } else if (cart.length > 0) {
      setViewMode('cart');
    } else if (activeReceipt) {
      setViewMode('receipt');
    } else {
      setViewMode('cart');
    }
  }, [open, initialViewMode, activeReceipt, cart.length]);

  const totalCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const originalSubtotal = roundSar(
    cart.reduce((sum, item) => sum + (item.originalUnitPrice ?? item.unitPrice) * item.quantity, 0)
  );
  const totalAmount = roundSar(
    cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  );
  const launchDiscountSavings = roundSar(Math.max(0, originalSubtotal - totalAmount));
  const activeLaunchPct = getActiveLaunchDiscountPercent(promoBoard);

  // Signature Cup Loyalty calculations (exclusively prod_signature — free cup discount is always at discounted cup price)
  const signatureCartItems = cart.filter(
    (item) => item.kind === 'product' && item.itemId === 'prod_signature'
  );
  const signatureCupCountInCart = signatureCartItems.reduce((sum, item) => sum + item.quantity, 0);
  const canRedeemFreeSignatureCup = Boolean(
    loyaltyMember && loyaltyMember.freeCupsAvailable > 0 && signatureCupCountInCart > 0
  );
  const isRedeemingFreeCup = Boolean(canRedeemFreeSignatureCup && redeemFreeCup);
  const firstSigItem = signatureCartItems[0];
  const firstSigExtraSaucesPrice = firstSigItem?.extraSauces
    ? firstSigItem.extraSauces.reduce((s, e) => s + e.price, 0)
    : 0;
  const baseSignatureCupPrice = firstSigItem
    ? roundSar(Math.max(0, firstSigItem.unitPrice - firstSigExtraSaucesPrice))
    : 24;
  const estimatedLoyaltyDiscount = isRedeemingFreeCup
    ? roundSar(Math.min(baseSignatureCupPrice, totalAmount))
    : 0;
  const finalPayableTotal = roundSar(Math.max(0, totalAmount - estimatedLoyaltyDiscount));
  const paidSignatureCupsInCart = Math.max(
    0,
    signatureCupCountInCart - (isRedeemingFreeCup ? 1 : 0)
  );

  // Poll live order status while the customer has an active non-terminal order
  useEffect(() => {
    if (!activeReceipt) return;
    const status = activeReceipt.order.status;
    if (status === 'completed' || status === 'cancelled') return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetchOrderTrackingStatus(
          activeReceipt.order.id,
          activeReceipt.trackingToken
        );
        if (!cancelled && res.status !== activeReceipt.order.status) {
          onReceiptStatusUpdated(res.status);
        }
      } catch {
        // Ignore transient network errors during background status polling
      }
    };

    // Poll immediately when drawer opens in receipt mode
    if (open && viewMode === 'receipt') {
      void poll();
    }

    const timer = window.setInterval(() => {
      void poll();
    }, 3500);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activeReceipt, onReceiptStatusUpdated, open, viewMode]);

  // Auto-attach Web Push subscription if permission is already granted, or detect iOS install requirement
  useEffect(() => {
    if (!activeReceipt) {
      setPushState('idle');
      return;
    }
    const status = activeReceipt.order.status;
    if (status === 'completed' || status === 'cancelled') return;

    const caps = getPushCapabilities();
    if (caps.needsHomeScreenForIOS) {
      setPushState('ios-install-required');
      return;
    }
    if (!caps.supported) {
      setPushState('unsupported');
      return;
    }
    if (caps.permission === 'denied') {
      setPushState('denied');
      return;
    }
    if (caps.permission === 'granted' && pushState !== 'subscribed') {
      let active = true;
      void subscribeOrderToPush(activeReceipt.order.id, activeReceipt.trackingToken, {
        promptPermission: false,
      }).then((outcome) => {
        if (active) setPushState(outcome);
      });
      return () => {
        active = false;
      };
    }
  }, [activeReceipt?.order.id, activeReceipt?.order.status, activeReceipt?.trackingToken, pushState]);

  if (!open) return null;

  const caps = getPushCapabilities();

  const formatSubmitError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : '';
    if (raw.includes('CUSTOMER_NAME_REQUIRED')) {
      return lang === 'ar'
        ? 'يرجى كتابة اسمك لنناديك عند الاستلام.'
        : 'Please enter your name for pickup.';
    }
    if (raw.includes('CUSTOMER_PHONE_REQUIRED')) {
      return lang === 'ar'
        ? 'يرجى إدخال رقم الجوال السعودي (يبدأ بـ 05) للتواصل معك عند الحاجة.'
        : 'Please enter your Saudi mobile number (05XXXXXXXX).';
    }
    if (raw.includes('INVALID_SAUDI_PHONE')) {
      return lang === 'ar'
        ? 'رقم الجوال غير صحيح. يرجى إدخال رقم سعودي صحيح من 10 أرقام يبدأ بـ 05 (مثال: 05XXXXXXXX).'
        : 'Invalid phone format. Please enter a valid 10-digit Saudi mobile number starting with 05 (e.g. 05XXXXXXXX).';
    }
    if (raw.includes('TOO_MANY_ORDERS')) {
      return lang === 'ar'
        ? 'تم إرسال عدة طلبات مؤخراً، يرجى الانتظار قليلاً.'
        : 'Too many orders submitted recently. Please wait a moment.';
    }
    if (raw.includes('ITEM_UNAVAILABLE')) {
      return lang === 'ar'
        ? 'أحد الأصناف في السلة غير متوفر حالياً. يرجى تحديث القائمة.'
        : 'One of the items in your order is currently unavailable.';
    }
    if (raw.includes('NO_FREE_CUP_AVAILABLE')) {
      return lang === 'ar'
        ? 'لا توجد مكافأة قيشا سيجنتشر مجانية متاحة حاليًا في رصيد الولاء.'
        : "No free GEESHA'S SIGNATURE reward is currently available in your account.";
    }
    if (raw.includes('LOYALTY_LOGIN_REQUIRED')) {
      return lang === 'ar'
        ? 'يرجى تسجيل الدخول في نظام الولاء أولاً لاستخدام المكافأة.'
        : 'Please sign in to your loyalty account first to redeem a reward.';
    }
    if (raw.includes('API_UNAVAILABLE')) {
      return lang === 'ar'
        ? 'تعذّر إرسال الطلب حالياً. يرجى المحاولة مرة أخرى أو الطلب عند الكاشير.'
        : 'Could not reach the ordering service right now. Please try again.';
    }
    return lang === 'ar'
      ? 'حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.'
      : 'Could not submit your order. Please try again.';
  };

  const focusValidationField = (field: 'name' | 'phone') => {
    const wrapper = field === 'name' ? nameFieldRef.current : phoneFieldRef.current;
    const input = field === 'name' ? nameInputRef.current : phoneInputRef.current;
    wrapper?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => {
      input?.focus({ preventScroll: true });
    }, 150);
  };

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    unlockAudioAlerts();
    setErrorMsg(null);
    setFieldError(null);

    if (!customerName.trim()) {
      setFieldError('name');
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى كتابة اسمك أولاً لنناديك عند الاستلام.'
          : 'Please enter your name first for pickup.'
      );
      focusValidationField('name');
      return;
    }

    if (!customerPhone.trim()) {
      setFieldError('phone');
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال رقم الجوال السعودي (05XXXXXXXX) لنتواصل معك عند الحاجة.'
          : 'Please enter your Saudi mobile number (05XXXXXXXX).'
      );
      focusValidationField('phone');
      return;
    }

    const normalizedPhone = normalizeSaudiPhone(customerPhone);
    if (!normalizedPhone) {
      setFieldError('phone');
      setErrorMsg(
        lang === 'ar'
          ? 'رقم الجوال غير صحيح. يرجى إدخال رقم سعودي من 10 أرقام يبدأ بـ 05 (مثال: 0551234567).'
          : 'Please enter a valid 10-digit Saudi mobile number starting with 05 (e.g. 0551234567).'
      );
      focusValidationField('phone');
      return;
    }

    if (cart.length === 0) return;

    const itemsPayload: CreateOrderItemInput[] = cart.map((item) => ({
      kind: item.kind,
      itemId: item.itemId,
      size: item.size,
      cupModifierId: item.cupChoice?.id,
      bowlModifierId: item.bowlChoice?.id,
      sauceIds: item.extraSauces?.map((s) => s.id),
      quantity: item.quantity,
    }));

    // Unlock Web Audio + ask for background Push Notification permission inside the click gesture
    unlockAudioAlerts();
    const currentCaps = getPushCapabilities();
    const permissionPromise =
      currentCaps.supported && currentCaps.permission === 'default'
        ? requestNotificationPermissionIfNeeded().catch(() => 'default' as const)
        : Promise.resolve(currentCaps.permission);

    setSubmitting(true);
    try {
      const [receipt] = await Promise.all([
        submitCustomerOrder({
          customerName: customerName.trim(),
          customerPhone: loyaltyMember ? loyaltyMember.phone : normalizedPhone,
          notes: notes.trim() || undefined,
          items: itemsPayload,
          redeemFreeSignatureCup: isRedeemingFreeCup || undefined,
        }),
        permissionPromise,
      ]);
      onClearCart();
      setNotes('');
      setRedeemFreeCup(false);
      if (receipt.loyaltyMember && onLoyaltyMemberUpdated) {
        onLoyaltyMemberUpdated(receipt.loyaltyMember);
      }
      setViewMode('receipt');
      onOrderSubmitted(receipt);

      // Subscribe the newly created order to background Web Push notifications immediately
      const outcome = await subscribeOrderToPush(receipt.order.id, receipt.trackingToken, {
        promptPermission: false,
      });
      setPushState(outcome);
    } catch (err) {
      setFieldError('general');
      setErrorMsg(formatSubmitError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableBackgroundPush = async () => {
    if (!activeReceipt) return;
    // Play loud test chime + short vibration immediately inside the user click gesture
    playCustomerTestChime();
    setLocalAlertsTested(true);
    onAlertsActivated?.();

    const currentCaps = getPushCapabilities();
    if (!currentCaps.supported || currentCaps.needsHomeScreenForIOS || currentCaps.permission === 'denied') {
      return;
    }

    setPushState('subscribing');
    const outcome = await subscribeOrderToPush(activeReceipt.order.id, activeReceipt.trackingToken, {
      promptPermission: true,
    });
    setPushState(outcome);
  };

  const handleManualStatusRefresh = async () => {
    if (!activeReceipt || refreshingStatus) return;
    setRefreshingStatus(true);
    try {
      const res = await fetchOrderTrackingStatus(
        activeReceipt.order.id,
        activeReceipt.trackingToken
      );
      if (res.status !== activeReceipt.order.status) {
        onReceiptStatusUpdated(res.status);
      }
    } catch {
      // Ignore transient refresh failure
    } finally {
      setRefreshingStatus(false);
    }
  };

  const showingReceipt = viewMode === 'receipt';
  const hasBothCartAndReceipt = Boolean(activeReceipt && cart.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={
        showingReceipt
          ? lang === 'ar'
            ? 'طلباتي'
            : 'My Orders'
          : lang === 'ar'
          ? 'سلة الطلب'
          : 'Your Order'
      }
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[92dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E6E6E8] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {showingReceipt ? (
              <Receipt className="w-5 h-5 text-[#111113] shrink-0" />
            ) : (
              <ShoppingBag className="w-5 h-5 text-[#111113] shrink-0" />
            )}
            <h2 className="text-base sm:text-lg font-bold text-[#111113] truncate inline-flex items-center gap-1.5">
              {showingReceipt && activeReceipt ? (
                <>
                  <span>{lang === 'ar' ? 'متابعة الطلب' : 'Order'}</span>
                  <bdi dir="ltr" className="font-mono-num">
                    #{activeReceipt.order.orderNumber}
                  </bdi>
                </>
              ) : showingReceipt ? (
                <span>{lang === 'ar' ? 'طلباتي' : 'My Orders'}</span>
              ) : (
                <span>{lang === 'ar' ? 'طلبك' : 'Your Order'}</span>
              )}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!showingReceipt && cart.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="px-2.5 py-1 text-[11px] font-semibold text-[#5C5C62] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {lang === 'ar' ? 'تفريغ السلة' : 'Clear'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="w-9 h-9 rounded-full bg-[#FAFAFA] text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Seamless Switcher when Customer Starts a New Order while Tracking an Existing Order */}
        {hasBothCartAndReceipt && activeReceipt && (
          <div className="px-5 pt-3 pb-0 bg-white shrink-0">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F4F4F5] rounded-xl border border-[#E6E6E8]">
              <button
                type="button"
                onClick={() => setViewMode('cart')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  !showingReceipt
                    ? 'bg-[#111113] text-white'
                    : 'text-[#5C5C62] hover:text-[#111113]'
                }`}
              >
                <span>{lang === 'ar' ? 'السلة الجديدة' : 'New Cart'}</span>
                <bdi dir="ltr" className="font-mono-num">
                  ({totalCount})
                </bdi>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('receipt')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  showingReceipt
                    ? activeReceipt.order.status === 'ready'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#111113] text-white'
                    : 'text-[#5C5C62] hover:text-[#111113]'
                }`}
              >
                <span>{lang === 'ar' ? 'متابعة الطلب' : 'Track Order'}</span>
                <bdi dir="ltr" className="font-mono-num">
                  #{activeReceipt.order.orderNumber}
                </bdi>
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        {showingReceipt && activeReceipt ? (
          <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5">
            {(() => {
              const info = getStatusInfo(activeReceipt.order.status, lang);
              const isReady = activeReceipt.order.status === 'ready';
              const isWaiting =
                activeReceipt.order.status === 'new' ||
                activeReceipt.order.status === 'preparing';
              return (
                <div className="space-y-3">
                  <div
                    className={`rounded-2xl p-5 text-center border transition-colors ${
                      isReady
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8]'
                    }`}
                  >
                    <div className="flex justify-center mb-2">
                      {isReady ? (
                        <BellRing className="w-8 h-8 animate-bounce" />
                      ) : activeReceipt.order.status === 'completed' ? (
                        <CheckCircle2 className="w-8 h-8" />
                      ) : (
                        <Clock className="w-8 h-8" />
                      )}
                    </div>
                    <div
                      className={`text-xs font-semibold ${
                        isReady ? 'text-emerald-100' : 'text-[#5C5C62]'
                      }`}
                    >
                      {lang === 'ar' ? 'رقم طلبك للاستلام' : 'Pickup Order Number'}
                    </div>
                    <div className="mt-1">
                      <bdi
                        dir="ltr"
                        className="font-mono-num text-4xl font-bold tracking-tight inline-block"
                      >
                        #{activeReceipt.order.orderNumber}
                      </bdi>
                    </div>
                    <div className="text-base font-bold mt-2">{info.label}</div>
                    <p
                      className={`text-xs mt-1 leading-relaxed ${
                        isReady ? 'text-emerald-50' : 'text-[#5C5C62]'
                      }`}
                    >
                      {info.hint}
                    </p>

                    {/* Clear 3-Step Status Progress Indicator (New -> Preparing -> Ready) */}
                    {(isWaiting || isReady) && (
                      <div className="mt-4 pt-3.5 border-t border-current/15 grid grid-cols-3 gap-2 text-[11px] font-bold">
                        {(
                          [
                            { id: 'new', ar: 'جديد', en: 'New', step: 1 },
                            { id: 'preparing', ar: 'قيد التحضير', en: 'Preparing', step: 2 },
                            { id: 'ready', ar: 'جاهز', en: 'Ready', step: 3 },
                          ] as const
                        ).map((s) => {
                          const currentStep =
                            activeReceipt.order.status === 'ready'
                              ? 3
                              : activeReceipt.order.status === 'preparing'
                              ? 2
                              : 1;
                          const done = currentStep >= s.step;
                          const active = currentStep === s.step;
                          return (
                            <div
                              key={s.id}
                              className={`rounded-lg py-1.5 px-2 transition-colors ${
                                isReady
                                  ? 'bg-white/20 text-white'
                                  : active
                                  ? 'bg-[#111113] text-white'
                                  : done
                                  ? 'bg-[#E4E4E7] text-[#111113]'
                                  : 'bg-white text-[#A1A1AA] border border-[#E6E6E8]'
                              }`}
                            >
                              {lang === 'ar' ? s.ar : s.en}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {(isWaiting || isReady) && (
                      <div className="mt-3 flex justify-center">
                        <button
                          type="button"
                          onClick={() => void handleManualStatusRefresh()}
                          disabled={refreshingStatus}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                            isReady
                              ? 'bg-white/15 hover:bg-white/25 text-white'
                              : 'bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#E6E6E8]'
                          }`}
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${refreshingStatus ? 'animate-spin' : ''}`}
                          />
                          <span>{lang === 'ar' ? 'تحديث الحالة' : 'Refresh Status'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {isWaiting && (
                    <div className="space-y-2.5">
                      {(() => {
                        const isAlertReady =
                          pushState === 'subscribed' || alertsActivated || localAlertsTested;
                        return (
                          <div
                            className={`rounded-xl border px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isAlertReady
                                ? 'border-emerald-200 bg-emerald-50/70'
                                : 'border-[#111113]/20 bg-[#FAFAFA]'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <BellRing
                                className={`w-4 h-4 shrink-0 mt-0.5 ${
                                  isAlertReady ? 'text-emerald-700' : 'text-[#111113]'
                                }`}
                              />
                              <div className="text-xs leading-relaxed">
                                <div
                                  className={`font-bold ${
                                    isAlertReady ? 'text-emerald-900' : 'text-[#111113]'
                                  }`}
                                >
                                  {pushState === 'subscribed'
                                    ? lang === 'ar'
                                      ? 'التنبيه الصوتي وإشعارات المتصفح مفعّلة ✓'
                                      : 'Sound & Browser Alerts Active ✓'
                                    : isAlertReady
                                    ? lang === 'ar'
                                      ? 'التنبيه الصوتي مفعّل ✓'
                                      : 'Sound Alert Active ✓'
                                    : lang === 'ar'
                                    ? 'فعّل التنبيه لتسمع صوت الجاهزية بوضوح'
                                    : 'Enable alerts for a loud pickup chime'}
                                </div>
                                <div
                                  className={
                                    isAlertReady ? 'text-emerald-800' : 'text-[#5C5C62]'
                                  }
                                >
                                  {pushState === 'subscribed'
                                    ? lang === 'ar'
                                      ? 'ستظهر نافذة كبيرة مع صوت واضح واهتزاز وإشعار متصفح فور جاهزية طلبك.'
                                      : 'A prominent alert, loud chime, vibration, and browser notification will fire when ready.'
                                    : pushState === 'ios-install-required'
                                    ? lang === 'ar'
                                      ? 'اضغط «تفعيل التنبيه» لفتح وتجربة الصوت الآن. لإشعارات الخلفية على آيفون، أضف الموقع للشاشة الرئيسية (مشاركة ← إضافة إلى الشاشة الرئيسية).'
                                      : 'Tap "Enable Alerts" to unlock and test the loud chime now. For iPhone background push, Add to Home Screen.'
                                    : pushState === 'denied'
                                    ? lang === 'ar'
                                      ? 'إذن إشعارات المتصفح محظور، لكن التنبيه الصوتي والنافذة الكبيرة داخل الموقع يعملان بوضوح عند إبقاء الصفحة مفتوحة.'
                                      : 'Browser notifications are blocked, but the loud in-page chime & full-screen alert still work while this page is open.'
                                    : lang === 'ar'
                                    ? 'اضغط «تفعيل التنبيه» لتجربة الصوت القوي وطلب إذن إشعارات المتصفح فور جاهزية طلبك.'
                                    : 'Tap "Enable Alerts" to test the loud chime and enable browser pickup notifications.'}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              {!isAlertReady ? (
                                <button
                                  type="button"
                                  disabled={pushState === 'subscribing'}
                                  onClick={() => void handleEnableBackgroundPush()}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    {pushState === 'subscribing'
                                      ? lang === 'ar'
                                        ? 'جارٍ التفعيل...'
                                        : 'Enabling...'
                                      : lang === 'ar'
                                      ? 'تفعيل التنبيه'
                                      : 'Enable Alerts'}
                                  </span>
                                </button>
                              ) : (
                                <>
                                  {pushState !== 'subscribed' &&
                                    pushState !== 'ios-install-required' &&
                                    pushState !== 'unsupported' &&
                                    pushState !== 'denied' && (
                                      <button
                                        type="button"
                                        disabled={pushState === 'subscribing'}
                                        onClick={() => void handleEnableBackgroundPush()}
                                        className="px-2.5 py-1.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                      >
                                        {lang === 'ar' ? 'تفعيل الإشعار' : 'Enable Push'}
                                      </button>
                                    )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playCustomerTestChime();
                                      setLocalAlertsTested(true);
                                      onAlertsActivated?.();
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#111113] hover:text-white text-[#111113] border border-emerald-300 hover:border-[#111113] text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{lang === 'ar' ? 'تجربة الصوت' : 'Test Sound'}</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="space-y-2 text-xs sm:text-sm border-b border-[#F0F0F2] pb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#5C5C62]">{lang === 'ar' ? 'الاسم' : 'Name'}</span>
                <span className="font-semibold text-[#111113]">
                  {activeReceipt.order.customerName}
                </span>
              </div>
              {activeReceipt.order.customerPhone && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#5C5C62]">{lang === 'ar' ? 'الجوال' : 'Phone'}</span>
                  <bdi className="font-mono-num font-medium text-[#111113]" dir="ltr">
                    {maskSaudiPhone(activeReceipt.order.customerPhone)}
                  </bdi>
                </div>
              )}
              {activeReceipt.order.notes && (
                <div className="pt-1 text-xs text-[#5C5C62]">
                  <span className="font-semibold text-[#111113] me-1">
                    {lang === 'ar' ? 'ملاحظات:' : 'Notes:'}
                  </span>{' '}
                  <span>{activeReceipt.order.notes}</span>
                </div>
              )}
            </div>

            <div className="divide-y divide-[#F0F0F2]">
              {activeReceipt.order.items.map((line) => {
                const readableSize =
                  line.size !== 'standard'
                    ? formatFoodSizeLabel(line.itemId, line.size, line.sizeLabel, lang)
                    : '';
                return (
                  <div key={line.lineId} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <div className="font-semibold text-[#111113] flex items-baseline flex-wrap gap-1.5">
                        <bdi dir="ltr" className="font-mono-num text-xs text-[#5C5C62]">
                          {line.quantity}×
                        </bdi>
                        <span>
                          {line.itemId === 'prod_signature'
                            ? SIGNATURE_BILINGUAL_TITLE
                            : formatDisplayName(lang === 'ar' ? line.nameAr : line.nameEn)}
                        </span>
                        {line.size !== 'standard' && (
                          <span className="text-xs font-normal text-[#5C5C62]">
                            (
                            {line.size === 'large'
                              ? lang === 'ar'
                                ? 'كبير'
                                : 'Large'
                              : lang === 'ar'
                              ? 'صغير'
                              : 'Small'}
                            {readableSize ? ` · ${readableSize}` : ''})
                          </span>
                        )}
                      </div>
                      {(line.cupChoice || line.bowlChoice) && (
                        <div className="text-xs text-[#5C5C62] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {line.cupChoice && (
                            <span className="inline-flex items-center gap-1">
                              <span>
                                {line.bowlChoice || line.itemId === 'prod_signature'
                                  ? lang === 'ar'
                                    ? 'المشروب:'
                                    : 'Drink:'
                                  : lang === 'ar'
                                  ? 'النكهة:'
                                  : 'Flavor:'}
                              </span>{' '}
                              <span className="font-medium text-[#3F3F46]">
                                {formatDisplayName(
                                  lang === 'ar' ? line.cupChoice.nameAr : line.cupChoice.nameEn
                                )}
                              </span>
                            </span>
                          )}
                          {line.cupChoice && line.bowlChoice && <span aria-hidden="true">·</span>}
                          {line.bowlChoice && (
                            <span className="inline-flex items-center gap-1">
                              <span>{lang === 'ar' ? 'الصحن:' : 'Bowl:'}</span>{' '}
                              <span className="font-medium text-[#3F3F46]">
                                {formatDisplayName(
                                  lang === 'ar' ? line.bowlChoice.nameAr : line.bowlChoice.nameEn
                                )}
                              </span>
                            </span>
                          )}
                        </div>
                      )}
                      {line.extraSauces && line.extraSauces.length > 0 && (
                        <div className="text-xs text-[#5C5C62] mt-0.5">
                          <span className="me-1">{lang === 'ar' ? 'صلصات:' : 'Sauces:'}</span>{' '}
                          <span>
                            {line.extraSauces
                              .map((s) =>
                                formatDisplayName(lang === 'ar' ? s.nameAr : s.nameEn)
                              )
                              .join(lang === 'ar' ? '، ' : ', ')}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[#111113] shrink-0 inline-flex items-baseline gap-2">
                      {line.originalLineTotal !== undefined && line.originalLineTotal > line.lineTotal && (
                        <bdi
                          dir="ltr"
                          className="text-sm font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                        >
                          {formatSar(line.originalLineTotal)}
                        </bdi>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <bdi dir="ltr">{formatSar(line.lineTotal)}</bdi>
                        <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeReceipt.order.launchDiscountAmount !== undefined &&
              activeReceipt.order.launchDiscountAmount > 0 && (
                <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#111113]">
                  <span className="font-bold">
                    {lang === 'ar'
                      ? `${normalizeCampaignLabel(activeReceipt.order.launchCampaignLabelAr)} (خصم ${activeReceipt.order.launchDiscountPercent ?? 20}%)`
                      : `${normalizeCampaignLabel(activeReceipt.order.launchCampaignLabelEn)} (${activeReceipt.order.launchDiscountPercent ?? 20}% OFF)`}
                  </span>
                  <span className="font-mono-num font-bold text-emerald-700 inline-flex items-center gap-1">
                    <bdi dir="ltr">-{formatSar(activeReceipt.order.launchDiscountAmount)}</bdi>
                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                  </span>
                </div>
              )}

            {activeReceipt.order.loyaltyDiscountAmount &&
              activeReceipt.order.loyaltyDiscountAmount > 0 && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-900">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <Gift className="w-4 h-4 shrink-0 text-emerald-700" />
                    <span>
                      {lang === 'ar'
                        ? 'مكافأة ولاء: قيشا سيجنتشر مجاني'
                        : "Loyalty Reward: Free GEESHA'S SIGNATURE"}
                    </span>
                  </span>
                  <span className="font-mono-num font-bold inline-flex items-center gap-1">
                    <bdi dir="ltr">-{formatSar(activeReceipt.order.loyaltyDiscountAmount)}</bdi>
                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                  </span>
                </div>
              )}

            {activeReceipt.order.loyaltyMemberPhone &&
              (activeReceipt.order.loyaltyPendingStamps ?? 0) > 0 && (
                <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#3F3F46]">
                  <Award className="w-4 h-4 text-[#111113] shrink-0" />
                  <span>
                    {activeReceipt.order.loyaltyStampsCredited
                      ? lang === 'ar'
                        ? `تمت إضافة +${activeReceipt.order.loyaltyPendingStamps} ختم قيشا سيجنتشر إلى رصيد الولاء.`
                        : `+${activeReceipt.order.loyaltyPendingStamps} GEESHA'S SIGNATURE stamp(s) added to your loyalty card.`
                      : lang === 'ar'
                      ? `تُضاف +${activeReceipt.order.loyaltyPendingStamps} ختم قيشا سيجنتشر تلقائيًا عند تأكيد تسليم الطلب.`
                      : `+${activeReceipt.order.loyaltyPendingStamps} GEESHA'S SIGNATURE stamp(s) will be credited automatically when pickup is confirmed.`}
                  </span>
                </div>
              )}

            <div className="pt-3 border-t border-[#E6E6E8] flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#111113]">
                  {lang === 'ar' ? 'الإجمالي' : 'Total'}
                </div>
                <div className="text-[11px] text-[#71717A]">
                  {lang === 'ar' ? 'الدفع عند الاستلام من الكاشير' : 'Pay at the cashier window'}
                </div>
              </div>
              <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-center gap-1.5">
                <bdi dir="ltr">{formatSar(activeReceipt.order.totalAmount)}</bdi>
                <SaudiRiyalSymbol className="h-[0.78em] w-auto" />
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onStartNewOrder}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-[#111113] bg-[#FAFAFA] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer"
                >
                  {lang === 'ar' ? 'طلب جديد' : 'New Order'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 px-4 py-2.5 text-sm font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer"
                >
                  {lang === 'ar' ? 'العودة للمنيو' : 'Back to Menu'}
                </button>
              </div>
              <p className="text-[11px] text-center text-[#71717A]">
                {lang === 'ar'
                  ? 'يبقى شريط متابعة هذا الطلب ظاهراً حتى تستلمه، حتى لو بدأت طلباً جديداً.'
                  : 'Tracking for this order stays visible until pickup, even if you start a new order.'}
              </p>
              <button
                type="button"
                onClick={onDismissReceipt}
                className="w-full py-1.5 text-[11px] font-medium text-[#71717A] hover:text-[#111113] transition-colors cursor-pointer"
              >
                {lang === 'ar' ? 'استلمت الطلب · إغلاق شريط المتابعة' : 'Order Picked Up · Hide Tracker'}
              </button>
            </div>
          </div>
        ) : showingReceipt ? (
          <div className="p-7 sm:p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FAFAFA] border border-[#E6E6E8] flex items-center justify-center mx-auto">
              <Receipt className="w-7 h-7 text-[#71717A]" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-[#111113]">
                {lang === 'ar' ? 'لا توجد طلبات حالياً' : 'No active orders right now'}
              </h3>
              <p className="text-xs sm:text-sm text-[#5C5C62] leading-relaxed max-w-xs mx-auto">
                {lang === 'ar'
                  ? 'بعد إرسال طلبك من المنيو، يمكنك متابعة حالته لحظياً (جديد / قيد التحضير / جاهز) وعرض الإيصال هنا في أي وقت.'
                  : 'Once you place an order from the menu, you can track its live status (New / Preparing / Ready) and view your receipt right here.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewMode('cart')}
                  className="w-full sm:w-auto px-5 py-2.5 bg-[#111113] text-white text-sm font-semibold rounded-xl hover:bg-[#27272A] transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'ar'
                      ? `الانتقال للسلة (${totalCount})`
                      : `Go to Cart (${totalCount})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className={`w-full sm:w-auto px-5 py-2.5 text-sm font-semibold rounded-xl transition-colors cursor-pointer ${
                  cart.length > 0
                    ? 'bg-[#FAFAFA] text-[#111113] border border-[#E6E6E8] hover:border-[#111113]'
                    : 'bg-[#111113] text-white hover:bg-[#27272A]'
                }`}
              >
                {lang === 'ar' ? 'تصفح المنيو' : 'Browse Menu'}
              </button>
            </div>
          </div>
        ) : cart.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <ShoppingBag className="w-10 h-10 text-[#D4D4D8] mx-auto" />
            <p className="text-sm font-medium text-[#5C5C62]">
              {lang === 'ar' ? 'سلة الطلب فارغة حالياً.' : 'Your order bag is currently empty.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-[#111113] text-white text-sm font-semibold rounded-lg hover:bg-[#27272A] transition-colors cursor-pointer"
            >
              {lang === 'ar' ? 'تصفح المنيو' : 'Browse Menu'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} noValidate className="flex flex-col min-h-0 flex-1">
            <div className="p-5 overflow-y-auto overscroll-contain space-y-5 flex-1">
              {/* Cart Line Items */}
              <div className="divide-y divide-[#F0F0F2]">
                {cart.map((item) => {
                  const readableSize =
                    item.size !== 'standard'
                      ? formatFoodSizeLabel(item.itemId, item.size, item.sizeLabel, lang)
                      : '';
                  return (
                    <div key={item.cartKey} className="py-3 first:pt-0 flex items-start gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-[#111113] leading-snug flex items-baseline flex-wrap gap-1.5">
                          <span>
                            {item.itemId === 'prod_signature'
                              ? SIGNATURE_BILINGUAL_TITLE
                              : formatDisplayName(lang === 'ar' ? item.nameAr : item.nameEn)}
                          </span>
                          {item.size !== 'standard' && (
                            <span className="text-xs font-medium text-[#5C5C62]">
                              (
                              {item.size === 'large'
                                ? lang === 'ar'
                                  ? 'كبير'
                                  : 'Large'
                                : lang === 'ar'
                                ? 'صغير'
                                : 'Small'}
                              {readableSize ? ` · ${readableSize}` : ''})
                            </span>
                          )}
                        </div>

                        {(item.cupChoice || item.bowlChoice) && (
                          <div className="text-xs text-[#5C5C62] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {item.cupChoice && (
                              <span className="inline-flex items-center gap-1">
                                <span>
                                  {item.bowlChoice || item.itemId === 'prod_signature'
                                    ? lang === 'ar'
                                      ? 'المشروب:'
                                      : 'Drink:'
                                    : lang === 'ar'
                                    ? 'النكهة:'
                                    : 'Flavor:'}
                                </span>{' '}
                                <span className="font-medium text-[#3F3F46]">
                                  {formatDisplayName(
                                    lang === 'ar' ? item.cupChoice.nameAr : item.cupChoice.nameEn
                                  )}
                                </span>
                              </span>
                            )}
                            {item.cupChoice && item.bowlChoice && <span aria-hidden="true">·</span>}
                            {item.bowlChoice && (
                              <span className="inline-flex items-center gap-1">
                                <span>{lang === 'ar' ? 'الصحن:' : 'Bowl:'}</span>{' '}
                                <span className="font-medium text-[#3F3F46]">
                                  {formatDisplayName(
                                    lang === 'ar' ? item.bowlChoice.nameAr : item.bowlChoice.nameEn
                                  )}
                                </span>
                              </span>
                            )}
                          </div>
                        )}

                        {item.extraSauces && item.extraSauces.length > 0 && (
                          <div className="text-xs text-[#5C5C62] mt-0.5">
                            <span className="me-1">{lang === 'ar' ? 'إضافات:' : 'Extras:'}</span>{' '}
                            <span>
                              {item.extraSauces
                                .map((s) =>
                                  formatDisplayName(lang === 'ar' ? s.nameAr : s.nameEn)
                                )
                                .join(lang === 'ar' ? '، ' : ', ')}
                            </span>
                          </div>
                        )}

                        <div className="mt-1.5 flex items-center flex-wrap gap-2.5">
                          <div className="font-mono-num text-sm font-bold text-[#111113] inline-flex items-baseline gap-2">
                            {(item.originalUnitPrice ?? item.unitPrice) > item.unitPrice && (
                              <bdi
                                dir="ltr"
                                className="text-xs sm:text-sm font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                              >
                                {formatSar((item.originalUnitPrice ?? item.unitPrice) * item.quantity)}
                              </bdi>
                            )}
                            <span className="inline-flex items-center gap-1">
                              <bdi dir="ltr">{formatSar(item.unitPrice * item.quantity)}</bdi>
                              <SaudiRiyalSymbol className="h-[0.92em] w-auto" />
                            </span>
                          </div>

                          {item.kind === 'product' && onEditItem && (
                            <button
                              type="button"
                              onClick={() => onEditItem(item)}
                              aria-label={
                                lang === 'ar'
                                  ? `تعديل ${formatDisplayName(item.nameAr)}`
                                  : `Edit ${formatDisplayName(item.nameEn)}`
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] hover:bg-white text-[11px] font-semibold text-[#111113] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3 h-3 shrink-0" />
                              <span>{lang === 'ar' ? 'تعديل' : 'Edit'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.cartKey, -1)}
                          aria-label={lang === 'ar' ? 'تقليل الكمية' : 'Decrease quantity'}
                          className="w-8 h-8 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] flex items-center justify-center text-[#111113] cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="font-mono-num w-6 text-center text-sm font-bold text-[#111113]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(item.cartKey, 1)}
                          aria-label={lang === 'ar' ? 'زيادة الكمية' : 'Increase quantity'}
                          className="w-8 h-8 rounded-lg border border-[#E6E6E8] bg-[#FAFAFA] hover:border-[#111113] flex items-center justify-center text-[#111113] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.cartKey)}
                          aria-label={lang === 'ar' ? 'حذف' : 'Remove'}
                          className="w-8 h-8 rounded-lg text-[#71717A] hover:text-[#111113] hover:bg-[#F4F4F5] flex items-center justify-center cursor-pointer ms-0.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Customer Info for Food Truck Pickup */}
              <div className="border-t border-[#E6E6E8] pt-4 space-y-3">
                <div className="text-xs font-bold text-[#111113]">
                  {lang === 'ar' ? 'بيانات استلام الطلب' : 'Pickup Details'}
                </div>

                <div ref={nameFieldRef}>
                  <label className="block text-xs font-semibold text-[#3F3F46] mb-1">
                    {lang === 'ar' ? 'الاسم *' : 'Your Name *'}
                  </label>
                  <input
                    ref={nameInputRef}
                    type="text"
                    required
                    maxLength={60}
                    autoComplete="name"
                    aria-invalid={fieldError === 'name'}
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                      if (fieldError === 'name') setFieldError(null);
                    }}
                    placeholder={lang === 'ar' ? 'مثال: محمد' : 'e.g. Alex'}
                    className={`w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border rounded-lg focus:outline-none text-[#111113] ${
                      fieldError === 'name'
                        ? 'border-red-600 ring-2 ring-red-600/15 bg-red-50/40'
                        : 'border-[#E6E6E8] focus:border-[#111113]'
                    }`}
                  />
                  {fieldError === 'name' && errorMsg && (
                    <p
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-700"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errorMsg}</span>
                    </p>
                  )}
                </div>

                {/* Loyalty Status & Free GEESHA'S SIGNATURE Redemption Box */}
                {loyaltyMember ? (
                  <div className="space-y-2">
                    {canRedeemFreeSignatureCup ? (
                      <button
                        type="button"
                        onClick={() => setRedeemFreeCup((prev) => !prev)}
                        className={`w-full rounded-xl border p-3 text-start flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isRedeemingFreeCup
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 text-emerald-950 border-emerald-300 hover:border-emerald-600'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Gift className="w-4 h-4 shrink-0 mt-0.5" />
                          <div className="text-xs leading-relaxed">
                            <div className="font-bold">
                              {lang === 'ar'
                                ? 'استخدم قيشا سيجنتشر المجاني في هذا الطلب'
                                : "Redeem 1 Free GEESHA'S SIGNATURE on this order"}
                            </div>
                            <div className={isRedeemingFreeCup ? 'text-emerald-100' : 'text-emerald-800'}>
                              {lang === 'ar'
                                ? `خصم ${formatSar(baseSignatureCupPrice)} ر.س (رصيدك: ${loyaltyMember.freeCupsAvailable})`
                                : `Save ${formatSar(baseSignatureCupPrice)} SAR (Available: ${loyaltyMember.freeCupsAvailable})`}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                            isRedeemingFreeCup
                              ? 'bg-white text-emerald-700'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {isRedeemingFreeCup
                            ? lang === 'ar'
                              ? 'مُفعّل ✓'
                              : 'Applied ✓'
                            : lang === 'ar'
                            ? 'تفعيل'
                            : 'Apply'}
                        </span>
                      </button>
                    ) : loyaltyMember.freeCupsAvailable > 0 ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                        <Gift className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? 'لديك قيشا سيجنتشر مجاني متاح — أضف «قيشا سيجنتشر» للسلة لاستخدامه مجانًا.'
                            : "You have a free GEESHA'S SIGNATURE — add GEESHA'S SIGNATURE to your bag to redeem it."}
                        </span>
                      </div>
                    ) : null}

                    {paidSignatureCupsInCart > 0 && (
                      <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] px-3.5 py-2.5 text-xs text-[#3F3F46] flex items-center gap-2">
                        <Award className="w-4 h-4 text-[#111113] shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? `تُضاف +${paidSignatureCupsInCart} ${
                                paidSignatureCupsInCart === 1 ? 'ختم قيشا سيجنتشر' : 'أختام قيشا سيجنتشر'
                              } تلقائيًا عند تأكيد تسليم الطلب (${loyaltyMember.stamps}/5 حاليًا).`
                            : `+${paidSignatureCupsInCart} GEESHA'S SIGNATURE stamp(s) will be credited automatically when pickup is confirmed (${loyaltyMember.stamps}/5 now).`}
                        </span>
                      </div>
                    )}
                  </div>
                ) : signatureCupCountInCart > 0 && onOpenLoyaltyAuth ? (
                  <div className="rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-start gap-2 min-w-0">
                      <Award className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
                      <span className="text-[#3F3F46] leading-relaxed">
                        {lang === 'ar'
                          ? 'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا — سجّل دخولك لحفظ الأختام.'
                          : "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE — sign in to earn stamps."}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenLoyaltyAuth}
                      className="px-3 py-1.5 bg-[#111113] hover:bg-[#27272A] text-white text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {lang === 'ar' ? 'دخول' : 'Sign In'}
                    </button>
                  </div>
                ) : null}

                <div ref={phoneFieldRef}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-[#3F3F46]">
                      {lang === 'ar' ? 'رقم الجوال *' : 'Mobile Number *'}
                    </label>
                    {loyaltyMember && (
                      <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'موثّق للولاء' : 'Loyalty Verified'}</span>
                      </span>
                    )}
                  </div>
                  <input
                    ref={phoneInputRef}
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    required
                    readOnly={Boolean(loyaltyMember)}
                    autoComplete="tel"
                    maxLength={20}
                    aria-invalid={fieldError === 'phone'}
                    value={loyaltyMember ? maskSaudiPhone(loyaltyMember.phone) : customerPhone}
                    onChange={(e) => {
                      if (loyaltyMember) return;
                      setCustomerPhone(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                      if (fieldError === 'phone') setFieldError(null);
                    }}
                    placeholder="05XXXXXXXX"
                    className={`w-full px-3.5 py-2.5 text-sm font-mono-num border rounded-lg focus:outline-none text-[#111113] ${
                      loyaltyMember
                        ? 'bg-[#F4F4F5] border-[#D4D4D8] cursor-not-allowed'
                        : fieldError === 'phone'
                        ? 'border-red-600 ring-2 ring-red-600/15 bg-red-50/40'
                        : 'bg-[#FAFAFA] focus:bg-white border-[#E6E6E8] focus:border-[#111113]'
                    }`}
                  />
                  {fieldError === 'phone' && errorMsg ? (
                    <p
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-700"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errorMsg}</span>
                    </p>
                  ) : (
                    <p className="text-[11px] text-[#71717A] mt-1">
                      {loyaltyMember
                        ? lang === 'ar'
                          ? 'مرتبط تلقائيًا بحساب الولاء الموثّق لاحتساب أختام قيشا سيجنتشر.'
                          : 'Linked automatically to your verified loyalty account.'
                        : lang === 'ar'
                        ? 'رقم جوال سعودي (10 أرقام يبدأ بـ 05) للتواصل معك عند الحاجة.'
                        : 'Saudi mobile number (10 digits starting with 05) in case we need to reach you.'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3F3F46] mb-1">
                    {lang === 'ar' ? 'ملاحظات للتحضير (اختياري)' : 'Order Notes (optional)'}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={250}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'مثال: بدون ثلج، الصوص على جنب، أو إبلاغنا بأي حساسية غذائية...'
                        : 'e.g. No ice, sauce on the side, or any food allergy note...'
                    }
                    className="w-full px-3.5 py-2 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113] resize-none"
                  />
                </div>

                {/* Clear Notification Permission Explanation */}
                {caps.needsHomeScreenForIOS ? (
                  <div className="rounded-xl border border-[#E6E6E8] bg-[#FAFAFA] px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-[#3F3F46] leading-relaxed">
                    <Share className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-[#111113] me-1">
                        {lang === 'ar' ? 'تلميح لمستخدمي آيفون:' : 'iPhone Tip:'}
                      </span>{' '}
                      {lang === 'ar'
                        ? 'أضف الموقع للشاشة الرئيسية (مشاركة ← إضافة إلى الشاشة الرئيسية) لتصلك إشعارات جاهزية طلبك حتى بعد إغلاق سفاري.'
                        : 'Add this menu to your Home Screen (Share → Add to Home Screen) to get pickup notifications even after closing Safari.'}
                    </div>
                  </div>
                ) : caps.supported && caps.permission === 'default' ? (
                  <div className="rounded-xl border border-[#E6E6E8] bg-[#FAFAFA] px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-[#3F3F46] leading-relaxed">
                    <BellRing className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-[#111113]">
                        {lang === 'ar'
                          ? 'فعّل التنبيه عشان نعلمك إذا جهز طلبك'
                          : "Allow alerts so we'll notify you when your order is ready"}
                      </span>
                      <span className="block text-[#5C5C62] mt-0.5">
                        {lang === 'ar'
                          ? 'بعد الضغط على «إرسال الطلب» اختر «سماح» للإشعارات ليصلك التنبيه حتى لو خرجت من المتصفح.'
                          : 'After submitting, tap Allow on the notification prompt so alerts reach you even if you leave the browser.'}
                      </span>
                    </div>
                  </div>
                ) : null}

              </div>
            </div>

            {/* Submit Footer */}
            <div className="px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-[#FAFAFA] border-t border-[#E6E6E8] space-y-2.5 shrink-0">
              {errorMsg && (
                <div
                  role="alert"
                  className="px-3 py-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold leading-relaxed flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {launchDiscountSavings > 0 && (
                <div className="flex items-center justify-between gap-2 text-xs text-emerald-700 font-semibold">
                  <span>
                    {lang === 'ar'
                      ? `${LAUNCH_CAMPAIGN_LABEL.ar} (خصم ${activeLaunchPct || 20}%)`
                      : `${LAUNCH_CAMPAIGN_LABEL.en} (${activeLaunchPct || 20}% off)`}
                  </span>
                  <span className="font-mono-num inline-flex items-center gap-1">
                    <bdi dir="ltr">-{formatSar(launchDiscountSavings)}</bdi>
                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                  </span>
                </div>
              )}

              {estimatedLoyaltyDiscount > 0 && (
                <div className="flex items-center justify-between gap-2 text-xs text-emerald-700 font-semibold">
                  <span>
                    {lang === 'ar'
                      ? 'خصم قيشا سيجنتشر المجاني'
                      : "Free GEESHA'S SIGNATURE Reward"}
                  </span>
                  <span className="font-mono-num inline-flex items-center gap-1">
                    <bdi dir="ltr">-{formatSar(estimatedLoyaltyDiscount)}</bdi>
                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-[#5C5C62] flex items-center flex-wrap gap-1">
                  <span>{lang === 'ar' ? 'الإجمالي' : 'Total'}</span>
                  <span>(</span>
                  <bdi dir="ltr" className="font-mono-num">
                    {totalCount}
                  </bdi>
                  <span>
                    {lang === 'ar'
                      ? totalCount >= 3 && totalCount <= 10
                        ? 'أصناف'
                        : 'صنف'
                      : totalCount === 1
                      ? 'item'
                      : 'items'}
                  </span>
                  <span>)</span>
                  <span aria-hidden="true">·</span>
                  <span>{lang === 'ar' ? 'الدفع عند الاستلام' : 'Pay at pickup'}</span>
                </div>
                <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-baseline gap-2.5 shrink-0">
                  {originalSubtotal > finalPayableTotal && (
                    <bdi
                      dir="ltr"
                      className="text-base sm:text-lg font-medium text-red-600/90 line-through decoration-red-600/75 decoration-[1px] px-0.5"
                    >
                      {formatSar(originalSubtotal)}
                    </bdi>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <bdi dir="ltr">{formatSar(finalPayableTotal)}</bdi>
                    <SaudiRiyalSymbol className="h-[0.78em] w-auto" />
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  lang === 'ar' ? (
                    'جارٍ إرسال الطلب...'
                  ) : (
                    'Submitting Order...'
                  )
                ) : (
                  <>
                    <span>{lang === 'ar' ? 'إرسال الطلب الآن —' : 'Submit Order —'}</span>
                    <bdi dir="ltr" className="font-mono-num">
                      {formatSar(finalPayableTotal)}
                    </bdi>
                    <SaudiRiyalSymbol className="h-[0.92em] w-auto" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

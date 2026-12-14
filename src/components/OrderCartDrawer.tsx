import { useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CreateOrderItemInput,
  Language,
  OrderStatus,
  SubmittedOrderReceipt,
} from '../types/menu';
import { fetchOrderTrackingStatus, submitCustomerOrder } from '../lib/orderService';
import { triggerCustomerReadyPulse, unlockAudioAlerts } from '../lib/alertSound';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

interface OrderCartDrawerProps {
  open: boolean;
  lang: Language;
  cart: CartItem[];
  activeReceipt: SubmittedOrderReceipt | null;
  onClose: () => void;
  onUpdateQty: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onClearCart: () => void;
  onOrderSubmitted: (receipt: SubmittedOrderReceipt) => void;
  onReceiptStatusUpdated: (status: OrderStatus) => void;
  onStartNewOrder: () => void;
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
  activeReceipt,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderSubmitted,
  onReceiptStatusUpdated,
  onStartNewOrder,
}: OrderCartDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBodyScrollLock(open);

  const totalCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const totalAmount = Number(
    cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0).toFixed(2)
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

    const timer = window.setInterval(() => {
      void poll();
    }, 3500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeReceipt, onReceiptStatusUpdated]);

  if (!open) return null;

  const formatSubmitError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : '';
    if (raw.includes('CUSTOMER_NAME_REQUIRED')) {
      return lang === 'ar' ? 'يرجى كتابة اسمك لتسليم الطلب.' : 'Please enter your name for pickup.';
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
    if (raw.includes('API_UNAVAILABLE')) {
      return lang === 'ar'
        ? 'تعذّر إرسال الطلب حالياً. يرجى المحاولة مرة أخرى أو الطلب عند الكاشير.'
        : 'Could not reach the ordering service right now. Please try again.';
    }
    return lang === 'ar'
      ? 'حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.'
      : 'Could not submit your order. Please try again.';
  };

  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!customerName.trim()) {
      setErrorMsg(
        lang === 'ar' ? 'يرجى كتابة اسمك لنناديك عند الاستلام.' : 'Please enter your name for pickup.'
      );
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

    // Unlock Web Audio right inside the submit click gesture so the Smart Buzzer rings reliably
    unlockAudioAlerts();

    setSubmitting(true);
    try {
      const receipt = await submitCustomerOrder({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        notes: notes.trim() || undefined,
        items: itemsPayload,
      });
      onClearCart();
      setNotes('');
      onOrderSubmitted(receipt);
    } catch (err) {
      setErrorMsg(formatSubmitError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const showingReceipt = Boolean(activeReceipt && cart.length === 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4 overscroll-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'سلة الطلب' : 'Your Order'}
    >
      <div
        className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-2xl border border-[#E6E6E8] overflow-hidden max-h-[92dvh] flex flex-col overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E6E6E8] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShoppingBag className="w-5 h-5 text-[#111113] shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-[#111113] truncate">
              {showingReceipt
                ? lang === 'ar'
                  ? `متابعة الطلب #${activeReceipt!.order.orderNumber}`
                  : `Order #${activeReceipt!.order.orderNumber}`
                : lang === 'ar'
                ? 'طلبك'
                : 'Your Order'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
            className="w-9 h-9 rounded-full bg-[#FAFAFA] text-[#111113] border border-[#E6E6E8] flex items-center justify-center hover:bg-[#111113] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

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
                    <div className="font-mono-num text-4xl font-bold mt-1 tracking-tight">
                      #{activeReceipt.order.orderNumber}
                    </div>
                    <div className="text-base font-bold mt-2">{info.label}</div>
                    <p
                      className={`text-xs mt-1 leading-relaxed ${
                        isReady ? 'text-emerald-50' : 'text-[#5C5C62]'
                      }`}
                    >
                      {info.hint}
                    </p>
                  </div>

                  {isWaiting && (
                    <div className="rounded-xl border border-[#E6E6E8] bg-white px-3.5 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <BellRing className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
                        <div className="text-xs leading-relaxed">
                          <div className="font-bold text-[#111113]">
                            {lang === 'ar' ? 'البيجر الذكي مفعّل' : 'Smart Buzzer Active'}
                          </div>
                          <div className="text-[#5C5C62]">
                            {lang === 'ar'
                              ? 'سيرن جوالك ويهتز تلقائياً فور جاهزية طلبك. أبقِ الصفحة مفتوحة.'
                              : 'Your phone will chime & vibrate as soon as your order is ready. Keep this page open.'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          unlockAudioAlerts();
                          triggerCustomerReadyPulse();
                        }}
                        className="px-2.5 py-1.5 bg-[#FAFAFA] hover:bg-[#111113] hover:text-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] text-[11px] font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {lang === 'ar' ? 'تجربة' : 'Test'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="space-y-2 text-xs sm:text-sm border-b border-[#F0F0F2] pb-4">
              <div className="flex items-center justify-between">
                <span className="text-[#5C5C62]">{lang === 'ar' ? 'الاسم' : 'Name'}</span>
                <span className="font-semibold text-[#111113]">
                  {activeReceipt.order.customerName}
                </span>
              </div>
              {activeReceipt.order.customerPhone && (
                <div className="flex items-center justify-between">
                  <span className="text-[#5C5C62]">{lang === 'ar' ? 'الجوال' : 'Phone'}</span>
                  <span className="font-mono-num font-medium text-[#111113]" dir="ltr">
                    {activeReceipt.order.customerPhone}
                  </span>
                </div>
              )}
              {activeReceipt.order.notes && (
                <div className="pt-1 text-xs text-[#5C5C62]">
                  <span className="font-semibold text-[#111113]">
                    {lang === 'ar' ? 'ملاحظات: ' : 'Notes: '}
                  </span>
                  {activeReceipt.order.notes}
                </div>
              )}
            </div>

            <div className="divide-y divide-[#F0F0F2]">
              {activeReceipt.order.items.map((line) => (
                <div key={line.lineId} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold text-[#111113]">
                      <span className="font-mono-num text-xs text-[#5C5C62] me-1.5">
                        {line.quantity}×
                      </span>
                      {lang === 'ar' ? line.nameAr : line.nameEn}
                      {line.size !== 'standard' && (
                        <span className="text-xs font-normal text-[#5C5C62] ms-1.5">
                          (
                          {line.size === 'large'
                            ? lang === 'ar'
                              ? 'كبير'
                              : 'Large'
                            : lang === 'ar'
                            ? 'صغير'
                            : 'Small'}
                          {line.sizeLabel ? ` · ${line.sizeLabel}` : ''})
                        </span>
                      )}
                    </div>
                    {(line.cupChoice || line.bowlChoice) && (
                      <div className="text-xs text-[#5C5C62] mt-0.5">
                        {line.cupChoice && (
                          <span>
                            {line.bowlChoice || line.itemId === 'prod_signature'
                              ? lang === 'ar'
                                ? 'الكوب: '
                                : 'Cup: '
                              : lang === 'ar'
                              ? 'النكهة: '
                              : 'Flavor: '}
                            {lang === 'ar' ? line.cupChoice.nameAr : line.cupChoice.nameEn}
                          </span>
                        )}
                        {line.cupChoice && line.bowlChoice && ' · '}
                        {line.bowlChoice && (
                          <span>
                            {lang === 'ar' ? 'الصحن: ' : 'Bowl: '}
                            {lang === 'ar' ? line.bowlChoice.nameAr : line.bowlChoice.nameEn}
                          </span>
                        )}
                      </div>
                    )}
                    {line.extraSauces && line.extraSauces.length > 0 && (
                      <div className="text-xs text-[#5C5C62] mt-0.5">
                        {lang === 'ar' ? 'صلصات: ' : 'Sauces: '}
                        {line.extraSauces
                          .map((s) => (lang === 'ar' ? s.nameAr : s.nameEn))
                          .join('، ')}
                      </div>
                    )}
                  </div>
                  <div className="font-mono-num text-sm font-bold text-[#111113] shrink-0 inline-flex items-center gap-1">
                    <span>{line.lineTotal}</span>
                    <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                  </div>
                </div>
              ))}
            </div>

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
                <span>{activeReceipt.order.totalAmount}</span>
                <SaudiRiyalSymbol className="h-[0.78em] w-auto" />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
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
          <form onSubmit={handleSubmitOrder} className="flex flex-col min-h-0 flex-1">
            <div className="p-5 overflow-y-auto overscroll-contain space-y-5 flex-1">
              {/* Cart Line Items */}
              <div className="divide-y divide-[#F0F0F2]">
                {cart.map((item) => (
                  <div key={item.cartKey} className="py-3 first:pt-0 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-[#111113] leading-snug">
                        {lang === 'ar' ? item.nameAr : item.nameEn}
                        {item.size !== 'standard' && (
                          <span className="text-xs font-medium text-[#5C5C62] ms-1.5">
                            (
                            {item.size === 'large'
                              ? lang === 'ar'
                                ? 'كبير'
                                : 'Large'
                              : lang === 'ar'
                              ? 'صغير'
                              : 'Small'}
                            {item.sizeLabel ? ` · ${item.sizeLabel}` : ''})
                          </span>
                        )}
                      </div>

                      {(item.cupChoice || item.bowlChoice) && (
                        <div className="text-xs text-[#5C5C62] mt-0.5">
                          {item.cupChoice && (
                            <span>
                              {item.bowlChoice || item.itemId === 'prod_signature'
                                ? lang === 'ar'
                                  ? 'الكوب: '
                                  : 'Cup: '
                                : lang === 'ar'
                                ? 'النكهة: '
                                : 'Flavor: '}
                              {lang === 'ar' ? item.cupChoice.nameAr : item.cupChoice.nameEn}
                            </span>
                          )}
                          {item.cupChoice && item.bowlChoice && ' · '}
                          {item.bowlChoice && (
                            <span>
                              {lang === 'ar' ? 'الصحن: ' : 'Bowl: '}
                              {lang === 'ar' ? item.bowlChoice.nameAr : item.bowlChoice.nameEn}
                            </span>
                          )}
                        </div>
                      )}

                      {item.extraSauces && item.extraSauces.length > 0 && (
                        <div className="text-xs text-[#5C5C62] mt-0.5">
                          {lang === 'ar' ? 'إضافات: ' : 'Extras: '}
                          {item.extraSauces
                            .map((s) => (lang === 'ar' ? s.nameAr : s.nameEn))
                            .join('، ')}
                        </div>
                      )}

                      <div className="font-mono-num text-xs font-bold text-[#111113] mt-1 inline-flex items-center gap-1">
                        <span>{Number((item.unitPrice * item.quantity).toFixed(2))}</span>
                        <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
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
                ))}
              </div>

              {/* Customer Info for Food Truck Pickup */}
              <div className="border-t border-[#E6E6E8] pt-4 space-y-3">
                <div className="text-xs font-bold text-[#111113]">
                  {lang === 'ar' ? 'بيانات استلام الطلب' : 'Pickup Details'}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3F3F46] mb-1">
                    {lang === 'ar' ? 'الاسم *' : 'Your Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: محمد' : 'e.g. Alex'}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#3F3F46] mb-1">
                    {lang === 'ar' ? 'رقم الجوال (اختياري)' : 'Phone Number (optional)'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    maxLength={30}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="05XXXXXXXX"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                  />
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
                        ? 'مثال: بدون ثلج، الصوص على جنب...'
                        : 'e.g. No ice, sauce on the side...'
                    }
                    className="w-full px-3.5 py-2 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113] resize-none"
                  />
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-lg bg-[#111113] text-white text-xs leading-relaxed">
                    {errorMsg}
                  </div>
                )}
              </div>
            </div>

            {/* Submit Footer */}
            <div className="px-5 py-4 bg-[#FAFAFA] border-t border-[#E6E6E8] space-y-3 shrink-0">
              <div className="flex items-center justify-between">
                <div className="text-xs text-[#5C5C62]">
                  {lang === 'ar'
                    ? `الإجمالي (${totalCount} ${totalCount === 1 ? 'صنف' : 'أصناف'}) · الدفع عند الاستلام`
                    : `Total (${totalCount} ${totalCount === 1 ? 'item' : 'items'}) · Pay at pickup`}
                </div>
                <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-center gap-1.5">
                  <span>{totalAmount}</span>
                  <SaudiRiyalSymbol className="h-[0.78em] w-auto" />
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
                    <span>
                      {lang === 'ar'
                        ? `إرسال الطلب الآن — ${totalAmount}`
                        : `Submit Order — ${totalAmount}`}
                    </span>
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

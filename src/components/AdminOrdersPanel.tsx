import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Banknote,
  BarChart3,
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  Gift,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  ShoppingBag,
  Store,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import type { CustomerOrder, Language, OrderStatus } from '../types/menu';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import {
  formatDisplayName,
  formatFoodSizeLabel,
  getRiyadhDayKey,
  normalizeCampaignLabel,
} from '../lib/formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  formatSar,
} from '../lib/pricing';

function buildWhatsAppReadyHref(order: CustomerOrder, lang: Language): string | null {
  const digits = (order.customerPhone || '').replace(/\D/g, '');
  if (digits.length < 9) return null;
  let normalized = digits;
  if (normalized.startsWith('00')) {
    normalized = normalized.slice(2);
  } else if (normalized.startsWith('05') && normalized.length === 10) {
    normalized = `966${normalized.slice(1)}`;
  } else if (normalized.startsWith('5') && normalized.length === 9) {
    normalized = `966${normalized}`;
  }
  const msg =
    lang === 'ar'
      ? `مرحباً ${order.customerName}، طلبك رقم #${order.orderNumber} من قيشا بايتز جاهز للاستلام الآن! تفضّل إلى الشباك.`
      : `Hi ${order.customerName}, your Geesha's Bite order #${order.orderNumber} is ready for pickup now!`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

type OrderFilter = 'active' | 'new' | 'preparing' | 'ready' | 'completed' | 'all';

interface AdminOrdersPanelProps {
  lang: Language;
  orders: CustomerOrder[];
  loading: boolean;
  errorMessage?: string | null;
  ephemeralStorage?: boolean;
  soundEnabled: boolean;
  autoPrintEnabled?: boolean;
  autoPrintSaving?: boolean;
  pendingPrintOrders?: CustomerOrder[];
  busyOrderId: string | null;
  onToggleSound: () => void;
  onToggleAutoPrint?: () => void;
  onPreviewReceipt?: (order: CustomerOrder) => void;
  onPrintReceipt?: (order: CustomerOrder) => void;
  onDismissPendingPrint?: (orderId: string) => void;
  onTestBell?: () => void;
  onOpenSales?: () => void;
  onOpenManualOrder?: () => void;
  onRefresh: () => void;
  onChangeStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onDeleteOrder: (orderId: string) => Promise<void>;
  onClearCompleted: () => Promise<void>;
}

function formatOrderTime(iso: string, lang: Language): string {
  try {
    const date = new Date(iso);
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

function getStatusLabel(status: OrderStatus, lang: Language): string {
  switch (status) {
    case 'new':
      return lang === 'ar' ? 'طلب جديد' : 'New Order';
    case 'preparing':
      return lang === 'ar' ? 'جاري التحضير' : 'Preparing';
    case 'ready':
      return lang === 'ar' ? 'جاهز للاستلام' : 'Ready';
    case 'completed':
      return lang === 'ar' ? 'تم التسليم' : 'Completed';
    case 'cancelled':
      return lang === 'ar' ? 'ملغي' : 'Cancelled';
  }
}

export function AdminOrdersPanel({
  lang,
  orders,
  loading,
  errorMessage = null,
  ephemeralStorage = false,
  soundEnabled,
  autoPrintEnabled = true,
  autoPrintSaving = false,
  pendingPrintOrders = [],
  busyOrderId,
  onToggleSound,
  onToggleAutoPrint,
  onPreviewReceipt,
  onPrintReceipt,
  onDismissPendingPrint,
  onTestBell,
  onOpenSales,
  onOpenManualOrder,
  onRefresh,
  onChangeStatus,
  onDeleteOrder,
  onClearCompleted,
}: AdminOrdersPanelProps) {
  const [filter, setFilter] = useState<OrderFilter>('active');
  const [cancelConfirmOrder, setCancelConfirmOrder] = useState<CustomerOrder | null>(null);

  const counts = useMemo(() => {
    const todayKey = getRiyadhDayKey(new Date());

    const newCount = orders.filter((o) => o.status === 'new').length;
    const prepCount = orders.filter((o) => o.status === 'preparing').length;
    const readyCount = orders.filter((o) => o.status === 'ready').length;
    const completedCount = orders.filter(
      (o) => o.status === 'completed' || o.status === 'cancelled'
    ).length;

    let todayRevenue = 0;
    let todayOrdersCount = 0;
    for (const o of orders) {
      if (o.status !== 'completed') continue;
      const d = new Date(o.createdAt);
      if (!Number.isNaN(d.getTime()) && getRiyadhDayKey(d) === todayKey) {
        todayRevenue += o.totalAmount;
        todayOrdersCount += 1;
      }
    }

    return {
      active: newCount + prepCount + readyCount,
      new: newCount,
      preparing: prepCount,
      ready: readyCount,
      completed: completedCount,
      all: orders.length,
      todayRevenue: Number(todayRevenue.toFixed(2)),
      todayOrdersCount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    switch (filter) {
      case 'active':
        return orders.filter(
          (o) => o.status === 'new' || o.status === 'preparing' || o.status === 'ready'
        );
      case 'new':
        return orders.filter((o) => o.status === 'new');
      case 'preparing':
        return orders.filter((o) => o.status === 'preparing');
      case 'ready':
        return orders.filter((o) => o.status === 'ready');
      case 'completed':
        return orders.filter((o) => o.status === 'completed' || o.status === 'cancelled');
      default:
        return orders;
    }
  }, [orders, filter]);

  const filterButtons: { id: OrderFilter; label: string; count: number }[] = [
    { id: 'active', label: lang === 'ar' ? 'النشطة' : 'Active', count: counts.active },
    { id: 'new', label: lang === 'ar' ? 'جديد' : 'New', count: counts.new },
    { id: 'preparing', label: lang === 'ar' ? 'قيد التحضير' : 'Preparing', count: counts.preparing },
    { id: 'ready', label: lang === 'ar' ? 'جاهز' : 'Ready', count: counts.ready },
    { id: 'completed', label: lang === 'ar' ? 'المكتملة' : 'Done', count: counts.completed },
    { id: 'all', label: lang === 'ar' ? 'الكل' : 'All', count: counts.all },
  ];

  const isAiStudioPreviewHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.includes('ais-dev-') || window.location.hostname.includes('ais-pre-'));

  return (
    <div className="space-y-5">
      {isAiStudioPreviewHost && (
        <div className="bg-white border-2 border-[#111113] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-[#111113]">
          <div className="flex items-start gap-2.5 leading-relaxed">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {lang === 'ar'
                ? 'أنت تتصفح الآن نسخة المعاينة المؤقتة. الطلبات المرسلة من الجوال عبر رمز QR تصل مباشرة إلى لوحة التحكم على موقعك الرسمي.'
                : 'You are viewing the temporary preview. Orders placed from phones via the QR code arrive on your live production admin dashboard.'}
            </span>
          </div>
          <a
            href="https://www.geeshabite.com/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center px-3.5 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'فتح أدمن الموقع المباشر' : 'Open Live Admin'}
          </a>
        </div>
      )}

      {/* Browser-Blocked Auto-Print Alert Banner */}
      {pendingPrintOrders.length > 0 && onPrintReceipt && (
        <div
          role="alert"
          className="bg-amber-50 border-2 border-amber-500 rounded-xl p-4 space-y-2.5 shadow-sm"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-950 leading-relaxed">
              <div className="font-bold">
                {lang === 'ar'
                  ? 'المتصفح منع الطباعة التلقائية بدون تفاعل مباشر — اضغط لطباعة الفاتورة الحرارية الآن:'
                  : 'Your browser blocked automatic printing without direct interaction — click to print the 80mm receipt now:'}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {pendingPrintOrders.map((pending) => (
              <div
                key={pending.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-300 rounded-lg px-3 py-2"
              >
                <div className="text-xs sm:text-sm font-bold text-[#111113] flex items-center flex-wrap gap-2">
                  <span className="font-mono-num px-2 py-0.5 rounded bg-[#111113] text-white">
                    #{pending.orderNumber}
                  </span>
                  <span>{pending.customerName}</span>
                  <span className="font-mono-num text-[#5C5C62]">
                    {formatSar(pending.totalAmount)} {lang === 'ar' ? 'ر.س' : 'SAR'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {onPreviewReceipt && (
                    <button
                      type="button"
                      onClick={() => onPreviewReceipt(pending)}
                      className="inline-flex items-center gap-1 px-3 py-2 bg-[#FAFAFA] hover:bg-[#F4F4F5] text-[#111113] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      <span>{lang === 'ar' ? 'معاينة' : 'Preview'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onPrintReceipt(pending)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'طباعة الفاتورة الآن' : 'Print Receipt Now'}</span>
                  </button>
                  {onDismissPendingPrint && (
                    <button
                      type="button"
                      onClick={() => onDismissPendingPrint(pending.id)}
                      aria-label={lang === 'ar' ? 'إغلاق التنبيه' : 'Dismiss'}
                      className="p-2 text-[#71717A] hover:text-[#111113] rounded-lg hover:bg-[#F4F4F5] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Header & Controls */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111113]">
              {lang === 'ar' ? 'الطلبات الواردة من المنيو' : 'Incoming Customer Orders'}
            </h2>
            <p className="text-xs text-[#5C5C62] mt-0.5">
              {lang === 'ar'
                ? 'تتحدث الطلبات تلقائياً كل بضع ثوانٍ عند إرسال أي عميل لطلب جديد.'
                : 'Orders refresh automatically every few seconds whenever a customer submits an order.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenManualOrder && (
              <button
                type="button"
                onClick={onOpenManualOrder}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold bg-[#111113] hover:bg-[#27272A] text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'ar' ? 'طلب يدوي جديد' : 'New Manual Order'}</span>
              </button>
            )}

            {onToggleAutoPrint && (
              <button
                type="button"
                role="switch"
                aria-checked={autoPrintEnabled}
                disabled={autoPrintSaving}
                onClick={onToggleAutoPrint}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  autoPrintEnabled
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700'
                    : 'bg-white text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    autoPrintEnabled ? 'bg-emerald-200' : 'bg-[#A1A1AA]'
                  }`}
                />
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {autoPrintEnabled
                    ? lang === 'ar'
                      ? 'طباعة تلقائية: مفعّلة'
                      : 'Auto-Print: On'
                    : lang === 'ar'
                    ? 'طباعة تلقائية: متوقفة'
                    : 'Auto-Print: Off'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSound}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                soundEnabled
                  ? 'bg-[#111113] text-white border-[#111113]'
                  : 'bg-white text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>
                {soundEnabled
                  ? lang === 'ar'
                    ? 'جرس الطلبات مفعّل'
                    : 'Order Bell On'
                  : lang === 'ar'
                  ? 'جرس الطلبات مكتوم'
                  : 'Order Bell Off'}
              </span>
            </button>

            {onTestBell && (
              <button
                type="button"
                onClick={onTestBell}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تجربة الجرس' : 'Test Bell'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </button>

            {counts.completed > 0 && (
              <button
                type="button"
                disabled={busyOrderId === 'clear-completed'}
                onClick={() => void onClearCompleted()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تنظيف المكتملة' : 'Clear Done'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#F0F0F2]">
          <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg p-3">
            <div className="text-[11px] text-[#71717A]">{lang === 'ar' ? 'طلبات جديدة' : 'New'}</div>
            <div className="font-mono-num text-2xl font-bold text-[#111113] mt-0.5">{counts.new}</div>
          </div>
          <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg p-3">
            <div className="text-[11px] text-[#71717A]">
              {lang === 'ar' ? 'قيد التحضير' : 'Preparing'}
            </div>
            <div className="font-mono-num text-2xl font-bold text-[#111113] mt-0.5">
              {counts.preparing}
            </div>
          </div>
          <div className="bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg p-3">
            <div className="text-[11px] text-[#71717A]">
              {lang === 'ar' ? 'جاهز للاستلام' : 'Ready'}
            </div>
            <div className="font-mono-num text-2xl font-bold text-emerald-700 mt-0.5">
              {counts.ready}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSales}
            className="text-start bg-[#111113] hover:bg-[#27272A] text-white rounded-lg p-3 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1 text-[11px] text-white/75">
              <span>{lang === 'ar' ? 'مبيعات اليوم (مُسلّمة)' : "Today's Delivered Sales"}</span>
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            </div>
            <div className="font-mono-num text-2xl font-bold mt-0.5 truncate inline-flex items-center gap-1.5">
              <span>{counts.todayRevenue}</span>
              <SaudiRiyalSymbol className="h-[0.72em] w-auto text-white/80" />
            </div>
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  active
                    ? 'bg-[#111113] text-white'
                    : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                }`}
              >
                {btn.label} ({btn.count})
              </button>
            );
          })}
        </div>
      </div>

      {errorMessage && (
        <div className="bg-[#111113] text-white rounded-xl p-4 flex items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="px-3 py-1.5 bg-white text-[#111113] text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {ephemeralStorage && (
        <div className="bg-white border-2 border-[#111113] rounded-xl p-4 flex items-start gap-3 text-xs sm:text-sm text-[#111113]">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <div className="font-bold">
              {lang === 'ar'
                ? 'تنبيه مهم لاستقبال الطلبات على Vercel'
                : 'Important Notice for Receiving Orders on Vercel'}
            </div>
            <p className="text-[#3F3F46]">
              {lang === 'ar'
                ? 'استضافة Vercel لا تحفظ الطلبات بين الطلبات بدون قاعدة تخزين متصلة. ادخل لوحة Vercel ← Storage ← أنشئ Redis أو Upstash Redis واربطه بالمشروع ثم اضغط Redeploy، وستصل جميع طلبات الآيفون والأندرويد هنا فوراً.'
                : 'Vercel serverless instances do not share temporary disk files across requests. In Vercel Dashboard → Storage, connect Redis or Upstash Redis to this project and redeploy so all mobile orders arrive here instantly.'}
            </p>
          </div>
        </div>
      )}

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="bg-white border border-[#E6E6E8] rounded-xl p-10 text-center space-y-2">
          <ShoppingBag className="w-10 h-10 text-[#D4D4D8] mx-auto" />
          <div className="text-sm font-bold text-[#111113]">
            {lang === 'ar' ? 'لا توجد طلبات في هذا القسم حالياً' : 'No orders here yet'}
          </div>
          <p className="text-xs text-[#71717A]">
            {lang === 'ar'
              ? 'سيظهر أي طلب جديد يرسله العميل من المنيو هنا فوراً.'
              : 'Any new order placed by a customer on the menu will appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredOrders.map((order) => {
            const isNew = order.status === 'new';
            const isBusy = busyOrderId === order.id;

            return (
              <article
                key={order.id}
                className={`bg-white rounded-xl p-5 flex flex-col justify-between gap-4 border ${
                  isNew ? 'border-2 border-[#111113]' : 'border-[#E6E6E8]'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top Row: Order Number + Time + Status */}
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#F0F0F2]">
                    <div>
                      <div className="flex items-center flex-wrap gap-2">
                        <bdi
                          dir="ltr"
                          className="font-mono-num text-2xl font-bold text-[#111113] leading-none"
                        >
                          #{order.orderNumber}
                        </bdi>
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-md ${
                            order.status === 'new'
                              ? 'bg-[#111113] text-white'
                              : order.status === 'ready'
                              ? 'bg-[#27272A] text-white'
                              : 'bg-[#F4F4F5] text-[#111113]'
                          }`}
                        >
                          {getStatusLabel(order.status, lang)}
                        </span>
                        {order.orderSource === 'cashier' && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200">
                            <Store className="w-3.5 h-3.5 shrink-0" />
                            <span>{lang === 'ar' ? 'طلب كاشير يدوي' : 'Manual Cashier Order'}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center flex-wrap gap-2 text-xs text-[#5C5C62] mt-2">
                        <span className="font-semibold text-[#111113]">{order.customerName}</span>
                        {order.customerPhone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <a
                              href={`tel:${order.customerPhone.replace(/[^0-9+]/g, '')}`}
                              dir="ltr"
                              className="inline-flex items-center gap-1 font-mono-num text-[#111113] hover:underline"
                            >
                              <Phone className="w-3 h-3" />
                              {order.customerPhone}
                            </a>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3 h-3" />
                          {formatOrderTime(order.createdAt, lang)}
                        </span>
                        {order.paymentMethod && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-[#111113]">
                              {order.paymentMethod === 'cash' ? (
                                <Banknote className="w-3.5 h-3.5" />
                              ) : (
                                <CreditCard className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {order.paymentMethod === 'cash'
                                  ? lang === 'ar'
                                    ? 'كاش'
                                    : 'Cash'
                                  : lang === 'ar'
                                  ? 'شبكة'
                                  : 'Card'}
                              </span>
                            </span>
                          </>
                        )}
                        {order.paymentStatus && (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border ${
                              order.paymentStatus === 'paid'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8]'
                            }`}
                          >
                            {order.paymentStatus === 'paid'
                              ? lang === 'ar'
                                ? 'مدفوع'
                                : 'Paid'
                              : lang === 'ar'
                              ? 'عند الاستلام'
                              : 'Pay on Pickup'}
                          </span>
                        )}
                        {order.hasPushSubscription && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <BellRing className="w-3 h-3" />
                              {lang === 'ar' ? 'إشعار خلفي مفعّل' : 'Push Active'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-end shrink-0">
                      <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-baseline gap-2">
                        {order.subtotalBeforeDiscount !== undefined &&
                          order.subtotalBeforeDiscount > order.totalAmount && (
                            <span className="text-base sm:text-lg font-bold text-red-600 line-through decoration-red-600 decoration-2">
                              {formatSar(order.subtotalBeforeDiscount)}
                            </span>
                          )}
                        <span className="inline-flex items-center gap-1">
                          <span>{formatSar(order.totalAmount)}</span>
                          <SaudiRiyalSymbol className="h-[0.75em] w-auto text-[#5C5C62]" />
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Launch Discount & Loyalty Reward Badges */}
                  {((order.launchDiscountAmount ?? 0) > 0 ||
                    order.loyaltyMemberPhone ||
                    (order.loyaltyRedeemedFreeCups ?? 0) > 0) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {(order.launchDiscountAmount ?? 0) > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border bg-[#FAFAFA] text-[#111113] border-[#E6E6E8]">
                          <span>
                            {lang === 'ar'
                              ? `${normalizeCampaignLabel(order.launchCampaignLabelAr || LAUNCH_CAMPAIGN_LABEL.ar)} (-${order.launchDiscountPercent ?? 20}%): -${formatSar(order.launchDiscountAmount ?? 0)} ر.س`
                              : `${normalizeCampaignLabel(order.launchCampaignLabelEn || LAUNCH_CAMPAIGN_LABEL.en)} (-${order.launchDiscountPercent ?? 20}%): -${formatSar(order.launchDiscountAmount ?? 0)} SAR`}
                          </span>
                        </div>
                      )}
                      {(order.loyaltyRedeemedFreeCups ?? 0) > 0 && (
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                            order.loyaltyFreeCupRefunded
                              ? 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8]'
                              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                          }`}
                        >
                          <Gift className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {lang === 'ar'
                              ? `مكافأة ولاء: قيشا سيجنتشر مجاني (-${formatSar(order.loyaltyDiscountAmount ?? 0)} ر.س)`
                              : `Loyalty Reward: Free GEESHA'S SIGNATURE (-${formatSar(order.loyaltyDiscountAmount ?? 0)} SAR)`}
                            {order.loyaltyFreeCupRefunded
                              ? lang === 'ar'
                                ? ' · تم استرجاعه'
                                : ' · Refunded'
                              : ''}
                          </span>
                        </div>
                      )}

                      {order.loyaltyMemberPhone && (order.loyaltyPendingStamps ?? 0) > 0 ? (
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                            order.loyaltyStampsCredited
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : 'bg-[#FAFAFA] text-[#111113] border-[#E6E6E8]'
                          }`}
                        >
                          <Award className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {order.loyaltyStampsCredited
                              ? lang === 'ar'
                                ? `تمت إضافة +${order.loyaltyPendingStamps} ختم قيشا سيجنتشر ✓`
                                : `+${order.loyaltyPendingStamps} GEESHA'S SIGNATURE stamp(s) credited ✓`
                              : order.status === 'cancelled'
                              ? lang === 'ar'
                                ? 'عضو ولاء (لم تُحتسب الأختام للإلغاء)'
                                : 'Loyalty member (cancelled — no stamps)'
                              : lang === 'ar'
                              ? `عضو ولاء · +${order.loyaltyPendingStamps} ختم عند التسليم`
                              : `Loyalty member · +${order.loyaltyPendingStamps} stamp(s) on delivery`}
                          </span>
                        </div>
                      ) : order.loyaltyMemberPhone ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8]">
                          <Award className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'ar' ? 'عضو ولاء موثّق' : 'Verified Loyalty Member'}</span>
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Customer Notes */}
                  {order.notes && (
                    <div className="p-3 bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg text-xs text-[#111113] leading-relaxed">
                      <span className="font-bold me-1">
                        {lang === 'ar' ? 'ملاحظة العميل:' : 'Note:'}
                      </span>{' '}
                      <span>{order.notes}</span>
                    </div>
                  )}

                  {/* Line Items */}
                  <div className="divide-y divide-[#F0F0F2]">
                    {order.items.map((line) => {
                      const readableSize =
                        line.size !== 'standard'
                          ? formatFoodSizeLabel(line.itemId, line.size, line.sizeLabel, lang)
                          : '';
                      return (
                        <div key={line.lineId} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0 text-sm">
                            <div className="font-semibold text-[#111113]">
                              <span className="font-mono-num text-xs font-bold me-1.5">
                                {line.quantity}×
                              </span>
                              {line.itemId === 'prod_signature'
                                ? SIGNATURE_BILINGUAL_TITLE
                                : formatDisplayName(lang === 'ar' ? line.nameAr : line.nameEn)}
                              {line.size !== 'standard' && (
                                <span className="text-xs font-medium text-[#5C5C62] ms-1.5">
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
                              <div className="text-xs text-[#5C5C62] mt-0.5">
                                {line.cupChoice && (
                                  <span>
                                    <span className="me-1">
                                      {line.bowlChoice || line.itemId === 'prod_signature'
                                        ? lang === 'ar'
                                          ? 'المشروب:'
                                          : 'Drink:'
                                        : lang === 'ar'
                                        ? 'النكهة:'
                                        : 'Flavor:'}
                                    </span>{' '}
                                    <span>
                                      {formatDisplayName(
                                        lang === 'ar' ? line.cupChoice.nameAr : line.cupChoice.nameEn
                                      )}
                                    </span>
                                  </span>
                                )}
                                {line.cupChoice && line.bowlChoice && ' · '}
                                {line.bowlChoice && (
                                  <span>
                                    <span className="me-1">
                                      {lang === 'ar' ? 'الصحن:' : 'Bowl:'}
                                    </span>{' '}
                                    <span>
                                      {formatDisplayName(
                                        lang === 'ar'
                                          ? line.bowlChoice.nameAr
                                          : line.bowlChoice.nameEn
                                      )}
                                    </span>
                                  </span>
                                )}
                              </div>
                            )}

                            {line.extraSauces && line.extraSauces.length > 0 && (
                              <div className="text-xs text-[#5C5C62] mt-0.5">
                                <span className="me-1">
                                  {lang === 'ar' ? 'صلصات:' : 'Sauces:'}
                                </span>{' '}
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

                          <div className="font-mono-num text-sm font-bold text-[#111113] shrink-0 mt-0.5 inline-flex items-baseline gap-2">
                            {line.originalLineTotal !== undefined &&
                              line.originalLineTotal > line.lineTotal && (
                                <span className="text-xs sm:text-sm font-bold text-red-600 line-through decoration-red-600 decoration-2">
                                  {formatSar(line.originalLineTotal)}
                                </span>
                              )}
                            <span className="inline-flex items-center gap-1">
                              <span>{formatSar(line.lineTotal)}</span>
                              <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Action Workflow Buttons */}
                <div className="pt-3 border-t border-[#F0F0F2] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {order.status === 'new' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onChangeStatus(order.id, 'preparing')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'بدء التحضير' : 'Start Preparing'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (order.orderSource === 'cashier') {
                              setCancelConfirmOrder(order);
                            } else {
                              void onChangeStatus(order.id, 'cancelled');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 bg-white hover:bg-[#F4F4F5] text-[#5C5C62] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>
                            {order.orderSource === 'cashier'
                              ? lang === 'ar'
                                ? 'إلغاء الطلب'
                                : 'Cancel Order'
                              : lang === 'ar'
                              ? 'إلغاء'
                              : 'Cancel'}
                          </span>
                        </button>
                      </>
                    )}

                    {order.status === 'preparing' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onChangeStatus(order.id, 'ready')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                          <span>
                            {order.orderSource === 'cashier'
                              ? lang === 'ar'
                                ? 'جاهز للاستلام'
                                : 'Mark Ready'
                              : lang === 'ar'
                              ? 'جاهز · تنبيه العميل'
                              : 'Mark Ready · Buzz Customer'}
                          </span>
                        </button>
                        {order.orderSource === 'cashier' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setCancelConfirmOrder(order)}
                            className="inline-flex items-center gap-1 px-3 py-2 bg-white hover:bg-[#F4F4F5] text-[#5C5C62] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'إلغاء الطلب' : 'Cancel Order'}</span>
                          </button>
                        )}
                      </>
                    )}

                    {order.status === 'ready' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onChangeStatus(order.id, 'completed')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'تم التسليم' : 'Mark Delivered'}</span>
                        </button>
                        {(() => {
                          const waHref = buildWhatsAppReadyHref(order, lang);
                          if (!waHref) return null;
                          return (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'تنبيه واتساب' : 'WhatsApp Alert'}</span>
                            </a>
                          );
                        })()}
                        {order.orderSource === 'cashier' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setCancelConfirmOrder(order)}
                            className="inline-flex items-center gap-1 px-3 py-2 bg-white hover:bg-[#F4F4F5] text-[#5C5C62] border border-[#E6E6E8] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>{lang === 'ar' ? 'إلغاء الطلب' : 'Cancel Order'}</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(onPreviewReceipt || onPrintReceipt) && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewReceipt ? onPreviewReceipt(order) : onPrintReceipt?.(order)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FAFAFA] hover:bg-[#111113] hover:text-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'طباعة الفاتورة' : 'Print Receipt'}</span>
                      </button>
                    )}

                    {(order.status === 'completed' || order.status === 'cancelled') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onDeleteOrder(order.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#71717A] hover:text-[#111113] hover:bg-[#F4F4F5] rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'حذف' : 'Delete'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Confirmation Dialog for Cancelling a Manual Cashier Order */}
      {cancelConfirmOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setCancelConfirmOrder(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-w-md w-full bg-white border border-[#E6E6E8] rounded-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FAFAFA] border border-[#E6E6E8] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-[#111113]" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#111113]">
                  {lang === 'ar'
                    ? `تأكيد إلغاء الطلب #${cancelConfirmOrder.orderNumber}`
                    : `Confirm Cancel Order #${cancelConfirmOrder.orderNumber}`}
                </h3>
                <p className="text-xs text-[#5C5C62] leading-relaxed">
                  {lang === 'ar'
                    ? 'سيتم إلغاء هذا الطلب اليدوي واستبعاده من المبيعات ولن تُضاف أي أختام ولاء.'
                    : 'This manual order will be cancelled, excluded from sales, and no loyalty stamps will be credited.'}
                </p>
                {(cancelConfirmOrder.loyaltyRedeemedFreeCups ?? 0) > 0 && (
                  <p className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2 mt-2">
                    {lang === 'ar'
                      ? 'سيتم استرجاع قيشا سيجنتشر المجاني تلقائياً إلى رصيد ولاء العميل.'
                      : "The redeemed free GEESHA'S SIGNATURE will be refunded to the customer's loyalty balance."}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F0F0F2]">
              <button
                type="button"
                onClick={() => setCancelConfirmOrder(null)}
                className="px-4 py-2.5 text-xs font-semibold text-[#5C5C62] hover:text-[#111113] bg-white border border-[#E6E6E8] rounded-xl cursor-pointer"
              >
                {lang === 'ar' ? 'تراجع' : 'Keep Order'}
              </button>
              <button
                type="button"
                disabled={busyOrderId === cancelConfirmOrder.id}
                onClick={async () => {
                  const target = cancelConfirmOrder;
                  setCancelConfirmOrder(null);
                  await onChangeStatus(target.id, 'cancelled');
                }}
                className="px-4 py-2.5 text-xs font-bold text-white bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 rounded-xl cursor-pointer"
              >
                {lang === 'ar' ? 'تأكيد إلغاء الطلب' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

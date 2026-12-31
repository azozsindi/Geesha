import { useMemo, useState } from 'react';
import {
  Award,
  Banknote,
  BarChart3,
  Check,
  Copy,
  CreditCard,
  History,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type { CustomerOrder, Language } from '../types/menu';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { formatDisplayName, getRiyadhDayKey } from '../lib/formatters';
import { getOrderRefundedAmount } from '../lib/orderReasons';

type SalesPeriod = 'today' | 'yesterday' | 'week' | 'all';

interface AdminSalesSummaryProps {
  lang: Language;
  orders: CustomerOrder[];
  loading: boolean;
  onRefresh: () => void;
  onOpenAuditLog?: () => void;
}

interface TopItemStat {
  key: string;
  nameAr: string;
  nameEn: string;
  quantity: number;
  revenue: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isOrderInPeriod(iso: string, period: SalesPeriod): boolean {
  if (period === 'all') return true;
  const orderDate = new Date(iso);
  if (Number.isNaN(orderDate.getTime())) return false;

  const now = new Date();
  const todayKey = getRiyadhDayKey(now);
  const orderKey = getRiyadhDayKey(orderDate);

  if (period === 'today') {
    return orderKey === todayKey;
  }
  if (period === 'yesterday') {
    const yesterdayKey = getRiyadhDayKey(new Date(now.getTime() - DAY_MS));
    return orderKey === yesterdayKey;
  }
  // Last 7 Riyadh calendar days inclusive of today
  const validKeys = new Set<string>();
  for (let i = 0; i < 7; i += 1) {
    validKeys.add(getRiyadhDayKey(new Date(now.getTime() - i * DAY_MS)));
  }
  return validKeys.has(orderKey);
}

function formatMoney(amount: number): string {
  const rounded = Number(amount.toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function AdminSalesSummary({
  lang,
  orders,
  loading,
  onRefresh,
  onOpenAuditLog,
}: AdminSalesSummaryProps) {
  const [period, setPeriod] = useState<SalesPeriod>('today');
  const [copied, setCopied] = useState(false);

  const periodOrders = useMemo(
    () => orders.filter((o) => isOrderInPeriod(o.createdAt, period)),
    [orders, period]
  );

  const stats = useMemo(() => {
    let totalRevenue = 0;
    let completedRevenue = 0;
    let pendingRevenue = 0;
    let completedCount = 0;
    let activeCount = 0;
    let cancelledCount = 0;
    let cancelledTotalAmount = 0;
    let refundsCount = 0;
    let refundedTotalAmount = 0;
    let refundedCashAmount = 0;
    let refundedCardAmount = 0;
    let totalItemsSold = 0;
    let extraSaucesSold = 0;
    let cashierCompletedCount = 0;
    let cashierCashRevenue = 0;
    let cashierCardRevenue = 0;

    const itemMap = new Map<string, TopItemStat>();

    // Collect all refund operations whose timestamp falls inside the selected period
    for (const order of orders) {
      if (Array.isArray(order.refunds) && order.refunds.length > 0) {
        for (const refund of order.refunds) {
          if (!isOrderInPeriod(refund.refundedAt, period)) continue;
          const amt = Math.max(0, Number(refund.amount) || 0);
          if (amt <= 0) continue;
          refundsCount += 1;
          refundedTotalAmount = Number((refundedTotalAmount + amt).toFixed(2));
          if (refund.method === 'cash') {
            refundedCashAmount = Number((refundedCashAmount + amt).toFixed(2));
          } else if (refund.method === 'card') {
            refundedCardAmount = Number((refundedCardAmount + amt).toFixed(2));
          }
        }
      } else if (
        typeof order.refundedAmount === 'number' &&
        order.refundedAmount > 0 &&
        isOrderInPeriod(order.createdAt, period)
      ) {
        const amt = Number(order.refundedAmount.toFixed(2));
        refundsCount += 1;
        refundedTotalAmount = Number((refundedTotalAmount + amt).toFixed(2));
      }
    }

    for (const order of periodOrders) {
      if (order.status === 'cancelled') {
        cancelledCount += 1;
        cancelledTotalAmount = Number((cancelledTotalAmount + (Number(order.totalAmount) || 0)).toFixed(2));
        continue;
      }

      const orderRefunded = Math.min(order.totalAmount, getOrderRefundedAmount(order));
      const netOrderAmount = Math.max(0, Number((order.totalAmount - orderRefunded).toFixed(2)));

      totalRevenue = Number((totalRevenue + netOrderAmount).toFixed(2));
      if (order.status !== 'completed') {
        activeCount += 1;
        pendingRevenue = Number((pendingRevenue + netOrderAmount).toFixed(2));
        continue;
      }

      completedCount += 1;
      completedRevenue = Number((completedRevenue + netOrderAmount).toFixed(2));
      if (order.orderSource === 'cashier') {
        cashierCompletedCount += 1;
        let cashRefundOnOrder = 0;
        let cardRefundOnOrder = 0;
        if (Array.isArray(order.refunds) && order.refunds.length > 0) {
          for (const refund of order.refunds) {
            if (refund.method === 'cash') cashRefundOnOrder += Number(refund.amount) || 0;
            else if (refund.method === 'card') cardRefundOnOrder += Number(refund.amount) || 0;
          }
        }
        if (order.paymentMethod === 'cash') {
          const netCash = Math.max(0, order.totalAmount - cashRefundOnOrder - (cardRefundOnOrder > 0 ? 0 : orderRefunded - cashRefundOnOrder));
          cashierCashRevenue = Number((cashierCashRevenue + netCash).toFixed(2));
          if (cardRefundOnOrder > 0) {
            cashierCardRevenue = Math.max(0, Number((cashierCardRevenue - cardRefundOnOrder).toFixed(2)));
          }
        } else if (order.paymentMethod === 'card') {
          const netCard = Math.max(0, order.totalAmount - cardRefundOnOrder - (cashRefundOnOrder > 0 ? 0 : orderRefunded - cardRefundOnOrder));
          cashierCardRevenue = Number((cashierCardRevenue + netCard).toFixed(2));
          if (cashRefundOnOrder > 0) {
            cashierCashRevenue = Math.max(0, Number((cashierCashRevenue - cashRefundOnOrder).toFixed(2)));
          }
        }
      }

      let remainingFreeCups = Math.max(0, Math.floor(Number(order.loyaltyRedeemedFreeCups) || 0));
      let remainingLoyaltyDiscount = Math.max(0, Number(order.loyaltyDiscountAmount) || 0);

      for (const line of order.items) {
        totalItemsSold += line.quantity;
        const extraSauces = Array.isArray(line.extraSauces) ? line.extraSauces : [];
        const saucesUnitSum = extraSauces.reduce((sum, s) => sum + (Number(s.price) || 0), 0);
        const saucesLineRevenue = Number((saucesUnitSum * line.quantity).toFixed(2));
        const baseLineRevenue = Math.max(0, Number((line.lineTotal - saucesLineRevenue).toFixed(2)));

        const flavorSuffixAr =
          line.cupChoice && line.itemId !== 'prod_signature'
            ? ` (${formatDisplayName(line.cupChoice.nameAr)})`
            : '';
        const flavorSuffixEn =
          line.cupChoice && line.itemId !== 'prod_signature'
            ? ` (${formatDisplayName(line.cupChoice.nameEn)})`
            : '';
        const key = `${line.kind}:${line.itemId}:${flavorSuffixEn}`;

        let paidQty = line.quantity;
        let paidRevenue = baseLineRevenue;

        // Deduct redeemed free loyalty Signature Cup(s) from paid revenue and log in a separate 0-SAR row
        if (
          line.kind === 'product' &&
          line.itemId === 'prod_signature' &&
          (remainingFreeCups > 0 || remainingLoyaltyDiscount > 0)
        ) {
          const freeQtyOnLine =
            remainingFreeCups > 0 ? Math.min(line.quantity, remainingFreeCups) : 0;
          const discountOnLine = Math.min(baseLineRevenue, remainingLoyaltyDiscount);
          paidQty = Math.max(0, line.quantity - freeQtyOnLine);
          paidRevenue = Math.max(0, Number((baseLineRevenue - discountOnLine).toFixed(2)));
          remainingFreeCups -= freeQtyOnLine;
          remainingLoyaltyDiscount = Math.max(
            0,
            Number((remainingLoyaltyDiscount - discountOnLine).toFixed(2))
          );

          if (freeQtyOnLine > 0) {
            const freeKey = 'loyalty_free:prod_signature:';
            const existingFree = itemMap.get(freeKey);
            if (existingFree) {
              existingFree.quantity += freeQtyOnLine;
            } else {
              itemMap.set(freeKey, {
                key: freeKey,
                nameAr: `${formatDisplayName(line.nameAr)} (مكافأة ولاء مجانية)`,
                nameEn: `${formatDisplayName(line.nameEn)} (Free Loyalty Reward)`,
                quantity: freeQtyOnLine,
                revenue: 0,
              });
            }
          }
        }

        if (paidQty > 0 || paidRevenue > 0) {
          const existing = itemMap.get(key);
          if (existing) {
            existing.quantity += paidQty;
            existing.revenue = Number((existing.revenue + paidRevenue).toFixed(2));
          } else {
            itemMap.set(key, {
              key,
              nameAr: `${formatDisplayName(line.nameAr)}${flavorSuffixAr}`,
              nameEn: `${formatDisplayName(line.nameEn)}${flavorSuffixEn}`,
              quantity: paidQty,
              revenue: paidRevenue,
            });
          }
        }

        // Attribute attached extra sauces to their own sauce entries so base item revenue stays pure
        for (const sauce of extraSauces) {
          totalItemsSold += line.quantity;
          extraSaucesSold += line.quantity;
          const sauceRevenue = Number(((Number(sauce.price) || 0) * line.quantity).toFixed(2));
          const sauceKey = `topping:${sauce.id}:`;
          const existingSauce = itemMap.get(sauceKey);
          if (existingSauce) {
            existingSauce.quantity += line.quantity;
            existingSauce.revenue = Number((existingSauce.revenue + sauceRevenue).toFixed(2));
          } else {
            itemMap.set(sauceKey, {
              key: sauceKey,
              nameAr: formatDisplayName(sauce.nameAr),
              nameEn: formatDisplayName(sauce.nameEn),
              quantity: line.quantity,
              revenue: sauceRevenue,
            });
          }
        }
      }
    }

    const validOrderCount = completedCount + activeCount;
    const avgOrderValue = completedCount > 0 ? completedRevenue / completedCount : 0;

    const topItems = Array.from(itemMap.values()).sort((a, b) => {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return b.quantity - a.quantity;
    });

    return {
      totalRevenue,
      completedRevenue,
      pendingRevenue,
      validOrderCount,
      completedCount,
      activeCount,
      cancelledCount,
      cancelledTotalAmount,
      refundsCount,
      refundedTotalAmount,
      refundedCashAmount,
      refundedCardAmount,
      cashierCompletedCount,
      cashierCashRevenue,
      cashierCardRevenue,
      totalItemsSold,
      extraSaucesSold,
      avgOrderValue,
      topItems,
    };
  }, [orders, period, periodOrders]);

  const periodOptions: { id: SalesPeriod; labelAr: string; labelEn: string }[] = [
    { id: 'today', labelAr: 'اليوم', labelEn: 'Today' },
    { id: 'yesterday', labelAr: 'أمس', labelEn: 'Yesterday' },
    { id: 'week', labelAr: 'آخر 7 أيام', labelEn: 'Last 7 Days' },
    { id: 'all', labelAr: 'الكل', labelEn: 'All Time' },
  ];

  const activePeriodLabel =
    periodOptions.find((p) => p.id === period)?.[lang === 'ar' ? 'labelAr' : 'labelEn'] ?? '';

  const handleCopySummary = async () => {
    const todayFormatted = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
      dateStyle: 'medium',
      timeZone: 'Asia/Riyadh',
    }).format(new Date());

    const topLines = stats.topItems
      .slice(0, 5)
      .map((item, idx) =>
        lang === 'ar'
          ? `${idx + 1}. ${item.nameAr} — ${item.quantity}× (${formatMoney(item.revenue)} ر.س)`
          : `${idx + 1}. ${item.nameEn} — ${item.quantity}x (${formatMoney(item.revenue)} SAR)`
      )
      .join('\n');

    const reportText =
      lang === 'ar'
        ? [
            `تقفيل مبيعات قيشا بايتز (${activePeriodLabel} · ${todayFormatted})`,
            `────────────────────`,
            `صافي المبيعات المُسلّمة: ${formatMoney(stats.completedRevenue)} ر.س`,
            stats.pendingRevenue > 0
              ? `طلبات نشطة/جاهزة غير مسلّمة بعد: ${formatMoney(stats.pendingRevenue)} ر.س`
              : '',
            `الطلبات الصالحة: ${stats.validOrderCount} (مُسلّم: ${stats.completedCount} · نشط: ${stats.activeCount})`,
            stats.cashierCompletedCount > 0
              ? `طلبات الكاشير المُسلّمة (صافي): ${stats.cashierCompletedCount} (شبكة: ${formatMoney(stats.cashierCardRevenue)} ر.س · كاش: ${formatMoney(stats.cashierCashRevenue)} ر.س)`
              : '',
            `متوسط الطلب المُسلّم: ${formatMoney(stats.avgOrderValue)} ر.س`,
            `إجمالي الوحدات المباعة (شامل الصوصات الإضافية): ${stats.totalItemsSold}`,
            `────────────────────`,
            `الطلبات الملغية (مستبعدة من المبيعات): ${stats.cancelledCount} طلب · بقيمة ${formatMoney(stats.cancelledTotalAmount)} ر.س`,
            `المبالغ المسترجعة (مستبعدة من المبيعات): ${formatMoney(stats.refundedTotalAmount)} ر.س (${stats.refundsCount} عملية · كاش: ${formatMoney(stats.refundedCashAmount)} ر.س · شبكة: ${formatMoney(stats.refundedCardAmount)} ر.س)`,
            topLines ? `\nالأكثر مبيعاً:\n${topLines}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            `Geesha's Bite Sales Summary (${activePeriodLabel} · ${todayFormatted})`,
            `────────────────────`,
            `Net Delivered Revenue: ${formatMoney(stats.completedRevenue)} SAR`,
            stats.pendingRevenue > 0
              ? `Pending / Undelivered Orders: ${formatMoney(stats.pendingRevenue)} SAR`
              : '',
            `Valid Orders: ${stats.validOrderCount} (Delivered: ${stats.completedCount} · Active: ${stats.activeCount})`,
            stats.cashierCompletedCount > 0
              ? `Delivered Cashier Orders (Net): ${stats.cashierCompletedCount} (Card: ${formatMoney(stats.cashierCardRevenue)} SAR · Cash: ${formatMoney(stats.cashierCashRevenue)} SAR)`
              : '',
            `Avg Delivered Order: ${formatMoney(stats.avgOrderValue)} SAR`,
            `Total Units Sold (incl. extra sauces): ${stats.totalItemsSold}`,
            `────────────────────`,
            `Cancelled Orders (Excluded): ${stats.cancelledCount} · Total Value: ${formatMoney(stats.cancelledTotalAmount)} SAR`,
            `Refunded Amounts (Excluded): ${formatMoney(stats.refundedTotalAmount)} SAR (${stats.refundsCount} refunds · Cash: ${formatMoney(stats.refundedCashAmount)} SAR · Card: ${formatMoney(stats.refundedCardAmount)} SAR)`,
            topLines ? `\nTop Selling Items:\n${topLines}` : '',
          ]
            .filter(Boolean)
            .join('\n');

    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const maxTopQty = Math.max(1, ...stats.topItems.map((item) => item.quantity));

  return (
    <div className="space-y-5">
      {/* Header & Period Switcher */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111113] flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#111113]" />
              <span>
                {lang === 'ar' ? 'ملخص المبيعات وتقفيل اليومية' : 'Daily Sales & Closing Summary'}
              </span>
            </h2>
            <p className="text-xs text-[#5C5C62] mt-0.5">
              {lang === 'ar'
                ? 'إحصائية فورية لصافي المبيعات والطلبات المكتملة (الطلبات الملغية والمبالغ المسترجعة مستبعدة من المبيعات وتظهر منفصلة بالأسفل).'
                : 'Live net revenue and order volume (cancelled orders and refunded amounts are excluded from sales and shown separately below).'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#111113] hover:bg-[#27272A] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copied
                  ? lang === 'ar'
                    ? 'تم نسخ التقرير!'
                    : 'Report Copied!'
                  : lang === 'ar'
                  ? 'نسخ تقرير التقفيل'
                  : 'Copy Closing Report'}
              </span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Period Filter Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-[#F0F0F2]">
          {periodOptions.map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#111113] text-white'
                    : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                }`}
              >
                {lang === 'ar' ? opt.labelAr : opt.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#111113] text-white rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-white/75">
              {lang === 'ar'
                ? `صافي المبيعات المُسلّمة (${activePeriodLabel})`
                : `Net Delivered Revenue (${activePeriodLabel})`}
            </span>
            <TrendingUp className="w-4 h-4 text-white/70 shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold tracking-tight inline-flex items-center gap-2">
            <span>{formatMoney(stats.completedRevenue)}</span>
            <SaudiRiyalSymbol className="h-[0.72em] w-auto text-white/80" />
          </div>
          <div className="text-[11px] text-white/70 tabular-nums space-y-0.5">
            {stats.pendingRevenue > 0 ? (
              <div className="inline-flex items-center flex-wrap gap-1">
                <span>
                  {lang === 'ar'
                    ? `غير مسلّمة بعد: ${formatMoney(stats.pendingRevenue)}`
                    : `Pending pickup: ${formatMoney(stats.pendingRevenue)}`}
                </span>
                <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
              </div>
            ) : (
              <div>
                {lang === 'ar'
                  ? 'صافي بعد استبعاد الملغي والمسترجع'
                  : 'Net after excluding cancelled & refunded'}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#71717A]">
              {lang === 'ar' ? 'عدد الطلبات الصالحة' : 'Valid Orders'}
            </span>
            <Receipt className="w-4 h-4 text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold text-[#111113]">
            {stats.validOrderCount}
          </div>
          <div className="text-[11px] text-[#5C5C62] tabular-nums space-y-0.5">
            <div>
              {lang === 'ar'
                ? `مُسلّم: ${stats.completedCount} · نشط: ${stats.activeCount}`
                : `Delivered: ${stats.completedCount} · Active: ${stats.activeCount}`}
            </div>
            {stats.cashierCompletedCount > 0 && (
              <div className="text-[#111113] font-medium">
                {lang === 'ar'
                  ? `يدوي كاشير: ${stats.cashierCompletedCount} (شبكة ${formatMoney(stats.cashierCardRevenue)} · كاش ${formatMoney(stats.cashierCashRevenue)})`
                  : `Manual POS: ${stats.cashierCompletedCount} (Card ${formatMoney(stats.cashierCardRevenue)} · Cash ${formatMoney(stats.cashierCashRevenue)})`}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#71717A]">
              {lang === 'ar' ? 'متوسط قيمة الطلب' : 'Avg Order Value'}
            </span>
            <BarChart3 className="w-4 h-4 text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold text-[#111113] inline-flex items-center gap-2">
            <span>{formatMoney(stats.avgOrderValue)}</span>
            <SaudiRiyalSymbol className="h-[0.72em] w-auto text-[#5C5C62]" />
          </div>
          <div className="text-[11px] text-[#5C5C62]">
            {lang === 'ar' ? 'لكل طلب مُسلّم' : 'Per delivered order'}
          </div>
        </div>

        <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#71717A]">
              {lang === 'ar' ? 'إجمالي الأصناف المباعة' : 'Items Sold'}
            </span>
            <ShoppingBag className="w-4 h-4 text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold text-[#111113]">
            {stats.totalItemsSold}
          </div>
          <div className="text-[11px] text-[#5C5C62]">
            {stats.extraSaucesSold > 0
              ? lang === 'ar'
                ? `${stats.topItems.length} أصناف مختلفة · شامل ${stats.extraSaucesSold} صوص إضافي`
                : `${stats.topItems.length} distinct items · incl. ${stats.extraSaucesSold} extra sauces`
              : lang === 'ar'
              ? `${stats.topItems.length} أصناف مختلفة · شامل الصوصات الإضافية`
              : `${stats.topItems.length} distinct items · incl. extra sauces`}
          </div>
        </div>
      </div>

      {/* Separate Cancellations & Refunds Section (Excluded from Sales) */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0F0F2]">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#111113] flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#991B1B]" />
              <span>
                {lang === 'ar'
                  ? 'الإلغاءات والاسترجاعات (مستبعدة من المبيعات)'
                  : 'Cancellations & Refunds (Excluded from Sales)'}
              </span>
            </h3>
            <p className="text-[11px] text-[#71717A] mt-0.5">
              {lang === 'ar'
                ? 'لا تدخل الطلبات الملغية ولا المبالغ المسترجعة ضمن مبيعات اليوم، وتُعرض هنا بشكل منفصل للمراجعة.'
                : 'Cancelled orders and refunded amounts are excluded from sales revenue and tracked separately here.'}
            </p>
          </div>
          {onOpenAuditLog && (
            <button
              type="button"
              onClick={onOpenAuditLog}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FAFAFA] hover:bg-[#111113] text-[#111113] hover:text-white border border-[#E6E6E8] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'عرض السجل الكامل' : 'View Full Audit Log'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Cancelled Orders Card */}
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2]/60 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#991B1B] inline-flex items-center gap-1.5">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? `الطلبات الملغية (${activePeriodLabel})`
                    : `Cancelled Orders (${activePeriodLabel})`}
                </span>
              </span>
              <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded bg-white text-[#991B1B] border border-[#FECACA]">
                {stats.cancelledCount} {lang === 'ar' ? 'طلب' : 'orders'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-1">
              <div className="font-mono-num text-2xl font-bold text-[#991B1B] inline-flex items-center gap-1.5">
                <span>{formatMoney(stats.cancelledTotalAmount)}</span>
                <SaudiRiyalSymbol className="h-[0.72em] w-auto" />
              </div>
              <span className="text-[11px] font-medium text-[#7F1D1D]">
                {lang === 'ar' ? 'القيمة الإجمالية للطلبات الملغية' : 'Total cancelled value'}
              </span>
            </div>
          </div>

          {/* Refunded Amounts Card */}
          <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED]/70 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#9A3412] inline-flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? `إجمالي المبالغ المسترجعة (${activePeriodLabel})`
                    : `Total Refunded (${activePeriodLabel})`}
                </span>
              </span>
              <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded bg-white text-[#9A3412] border border-[#FED7AA]">
                {stats.refundsCount} {lang === 'ar' ? 'عملية' : 'refunds'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-1 flex-wrap">
              <div className="font-mono-num text-2xl font-bold text-[#9A3412] inline-flex items-center gap-1.5">
                <span>{formatMoney(stats.refundedTotalAmount)}</span>
                <SaudiRiyalSymbol className="h-[0.72em] w-auto" />
              </div>
              <div className="inline-flex items-center gap-3 text-[11px] font-semibold text-[#7C2D12] tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Banknote className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar' ? 'كاش:' : 'Cash:'} {formatMoney(stats.refundedCashAmount)}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ar' ? 'شبكة:' : 'Card:'} {formatMoney(stats.refundedCardAmount)}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top Selling Items Leaderboard */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#F0F0F2]">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#111113]" />
            <h3 className="text-base font-bold text-[#111113]">
              {lang === 'ar' ? 'الأصناف الأكثر مبيعاً' : 'Top Selling Items'}
            </h3>
          </div>
          <span className="text-xs text-[#71717A] tabular-nums">{activePeriodLabel}</span>
        </div>

        {stats.topItems.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#111113]">
              {lang === 'ar' ? 'لا توجد مبيعات مسجلة في هذه الفترة بعد' : 'No sales recorded in this period yet'}
            </p>
            <p className="text-xs text-[#71717A]">
              {lang === 'ar'
                ? 'بمجرد وصول طلبات من العملاء ستظهر إحصائيات المبيعات والأكثر طلباً هنا تلقائياً.'
                : 'Once customer orders come in, sales stats and bestsellers will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {stats.topItems.slice(0, 10).map((item, idx) => {
              const barPct = Math.max(8, Math.round((item.quantity / maxTopQty) * 100));
              return (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`font-mono-num text-xs font-bold w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                          idx === 0
                            ? 'bg-[#111113] text-white'
                            : 'bg-[#F4F4F5] text-[#5C5C62]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-[#111113] truncate">
                        {lang === 'ar' ? item.nameAr : item.nameEn}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className="font-mono-num text-xs font-semibold text-[#5C5C62]">
                        {item.quantity}×
                      </span>
                      <span className="font-mono-num text-sm font-bold text-[#111113] min-w-[72px] inline-flex items-center justify-end gap-1">
                        <span>{formatMoney(item.revenue)}</span>
                        <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full bg-[#F4F4F5] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#111113] rounded-full transition-all duration-300"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

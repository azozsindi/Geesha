import { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Check,
  Copy,
  Receipt,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import type { CustomerOrder, Language } from '../types/menu';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { formatDisplayName, getRiyadhDayKey } from '../lib/formatters';

type SalesPeriod = 'today' | 'yesterday' | 'week' | 'all';

interface AdminSalesSummaryProps {
  lang: Language;
  orders: CustomerOrder[];
  loading: boolean;
  onRefresh: () => void;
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
    let totalItemsSold = 0;
    let extraSaucesSold = 0;
    let cashierCompletedCount = 0;
    let cashierCashRevenue = 0;
    let cashierCardRevenue = 0;

    const itemMap = new Map<string, TopItemStat>();

    for (const order of periodOrders) {
      if (order.status === 'cancelled') {
        cancelledCount += 1;
        continue;
      }

      totalRevenue += order.totalAmount;
      if (order.status !== 'completed') {
        activeCount += 1;
        pendingRevenue += order.totalAmount;
        continue;
      }

      completedCount += 1;
      completedRevenue += order.totalAmount;
      if (order.orderSource === 'cashier') {
        cashierCompletedCount += 1;
        if (order.paymentMethod === 'cash') {
          cashierCashRevenue = Number((cashierCashRevenue + order.totalAmount).toFixed(2));
        } else if (order.paymentMethod === 'card') {
          cashierCardRevenue = Number((cashierCardRevenue + order.totalAmount).toFixed(2));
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
      cashierCompletedCount,
      cashierCashRevenue,
      cashierCardRevenue,
      totalItemsSold,
      extraSaucesSold,
      avgOrderValue,
      topItems,
    };
  }, [periodOrders]);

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
            `المبيعات المُسلّمة فعلياً: ${formatMoney(stats.completedRevenue)} ر.س`,
            stats.pendingRevenue > 0
              ? `طلبات نشطة/جاهزة غير مسلّمة بعد: ${formatMoney(stats.pendingRevenue)} ر.س`
              : '',
            `الطلبات: ${stats.validOrderCount} (مُسلّم: ${stats.completedCount} · نشط: ${stats.activeCount} · ملغي: ${stats.cancelledCount})`,
            stats.cashierCompletedCount > 0
              ? `طلبات الكاشير المُسلّمة: ${stats.cashierCompletedCount} (شبكة: ${formatMoney(stats.cashierCardRevenue)} ر.س · كاش: ${formatMoney(stats.cashierCashRevenue)} ر.س)`
              : '',
            `متوسط الطلب المُسلّم: ${formatMoney(stats.avgOrderValue)} ر.س`,
            `إجمالي الوحدات المباعة (شامل الصوصات الإضافية): ${stats.totalItemsSold}`,
            topLines ? `\nالأكثر مبيعاً:\n${topLines}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        : [
            `Geesha's Bite Sales Summary (${activePeriodLabel} · ${todayFormatted})`,
            `────────────────────`,
            `Delivered Revenue: ${formatMoney(stats.completedRevenue)} SAR`,
            stats.pendingRevenue > 0
              ? `Pending / Undelivered Orders: ${formatMoney(stats.pendingRevenue)} SAR`
              : '',
            `Orders: ${stats.validOrderCount} (Delivered: ${stats.completedCount} · Active: ${stats.activeCount} · Cancelled: ${stats.cancelledCount})`,
            stats.cashierCompletedCount > 0
              ? `Delivered Cashier Orders: ${stats.cashierCompletedCount} (Card: ${formatMoney(stats.cashierCardRevenue)} SAR · Cash: ${formatMoney(stats.cashierCashRevenue)} SAR)`
              : '',
            `Avg Delivered Order: ${formatMoney(stats.avgOrderValue)} SAR`,
            `Total Units Sold (incl. extra sauces): ${stats.totalItemsSold}`,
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
                ? 'إحصائية فورية لإجمالي المبيعات، الطلبات المكتملة، وأكثر الأصناف مبيعاً (تستبعد الطلبات الملغية تلقائياً).'
                : 'Live revenue, order volume, and bestselling items (cancelled orders are automatically excluded).'}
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
                ? `المبيعات المُسلّمة (${activePeriodLabel})`
                : `Delivered Revenue (${activePeriodLabel})`}
            </span>
            <TrendingUp className="w-4 h-4 text-white/70 shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold tracking-tight inline-flex items-center gap-2">
            <span>{formatMoney(stats.completedRevenue)}</span>
            <SaudiRiyalSymbol className="h-[0.72em] w-auto text-white/80" />
          </div>
          <div className="text-[11px] text-white/70 tabular-nums inline-flex items-center flex-wrap gap-1">
            {stats.pendingRevenue > 0 ? (
              <>
                <span>
                  {lang === 'ar'
                    ? `غير مسلّمة بعد: ${formatMoney(stats.pendingRevenue)}`
                    : `Pending pickup: ${formatMoney(stats.pendingRevenue)}`}
                </span>
                <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
              </>
            ) : (
              <span>
                {lang === 'ar'
                  ? 'جميع الطلبات في هذه الفترة مُسلّمة'
                  : 'All orders in this period delivered'}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#71717A]">
              {lang === 'ar' ? 'عدد الطلبات' : 'Orders Count'}
            </span>
            <Receipt className="w-4 h-4 text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-num text-3xl font-bold text-[#111113]">
            {stats.validOrderCount}
          </div>
          <div className="text-[11px] text-[#5C5C62] tabular-nums space-y-0.5">
            <div>
              {lang === 'ar'
                ? `مُسلّم: ${stats.completedCount} · نشط: ${stats.activeCount}${
                    stats.cancelledCount > 0 ? ` · ملغي: ${stats.cancelledCount}` : ''
                  }`
                : `Delivered: ${stats.completedCount} · Active: ${stats.activeCount}${
                    stats.cancelledCount > 0 ? ` · Cancelled: ${stats.cancelledCount}` : ''
                  }`}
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

import { useMemo, useState } from 'react';
import {
  Banknote,
  CreditCard,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import type {
  CustomerOrder,
  Language,
  OrderAuditEvent,
  OrderAuditEventType,
} from '../types/menu';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { getRiyadhDayKey } from '../lib/formatters';
import { formatRiyadhDateTime } from '../lib/orderReasons';

type AuditPeriod = 'today' | 'yesterday' | 'week' | 'all';
type AuditTypeFilter = 'all' | OrderAuditEventType;

interface AdminAuditLogPanelProps {
  lang: Language;
  auditLog: OrderAuditEvent[];
  orders: CustomerOrder[];
  loading: boolean;
  onRefresh: () => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isTimestampInPeriod(iso: string, period: AuditPeriod): boolean {
  if (period === 'all') return true;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;

  const now = new Date();
  const todayKey = getRiyadhDayKey(now);
  const key = getRiyadhDayKey(date);

  if (period === 'today') return key === todayKey;
  if (period === 'yesterday') {
    return key === getRiyadhDayKey(new Date(now.getTime() - DAY_MS));
  }
  const validKeys = new Set<string>();
  for (let i = 0; i < 7; i += 1) {
    validKeys.add(getRiyadhDayKey(new Date(now.getTime() - i * DAY_MS)));
  }
  return validKeys.has(key);
}

function formatMoney(amount: number): string {
  const rounded = Number(amount.toFixed(2));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function AdminAuditLogPanel({
  lang,
  auditLog,
  orders,
  loading,
  onRefresh,
}: AdminAuditLogPanelProps) {
  const [period, setPeriod] = useState<AuditPeriod>('all');
  const [typeFilter, setTypeFilter] = useState<AuditTypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Merge server auditLog with any local order cancellations/refunds so nothing is ever missing
  const allEvents = useMemo<OrderAuditEvent[]>(() => {
    const byId = new Map<string, OrderAuditEvent>();
    for (const ev of auditLog) {
      byId.set(ev.id, ev);
    }

    const cancelOrderIds = new Set(
      Array.from(byId.values())
        .filter((e) => e.type === 'cancellation')
        .map((e) => e.orderId)
    );

    for (const order of orders) {
      if (order.status === 'cancelled' && !cancelOrderIds.has(order.id)) {
        const syntheticId = `cancel_ord_${order.id}`;
        byId.set(syntheticId, {
          id: syntheticId,
          type: 'cancellation',
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          orderTotal: order.totalAmount,
          reasonCode: order.cancellation?.reasonCode ?? 'other',
          reasonText:
            order.cancellation?.reasonText ||
            (lang === 'ar' ? 'ملغي (سجل سابق)' : 'Cancelled (legacy record)'),
          performedAt: order.cancellation?.cancelledAt ?? order.updatedAt ?? order.createdAt,
          performedBy: order.cancellation?.cancelledBy ?? 'admin',
        });
      }

      if (Array.isArray(order.refunds)) {
        for (const refund of order.refunds) {
          const auditId = `aud_ref_${refund.id}`;
          if (byId.has(auditId)) continue;
          byId.set(auditId, {
            id: auditId,
            type: 'refund',
            orderId: order.id,
            orderNumber: order.orderNumber,
            customerName: order.customerName,
            orderTotal: order.totalAmount,
            reasonCode: refund.reasonCode,
            reasonText: refund.reasonText,
            performedAt: refund.refundedAt,
            performedBy: refund.refundedBy,
            refundAmount: refund.amount,
            refundMethod: refund.method,
          });
        }
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.performedAt).getTime() - new Date(a.performedAt).getTime()
    );
  }, [auditLog, lang, orders]);

  const periodEvents = useMemo(
    () => allEvents.filter((ev) => isTimestampInPeriod(ev.performedAt, period)),
    [allEvents, period]
  );

  const summary = useMemo(() => {
    let cancellationCount = 0;
    let cancellationTotal = 0;
    let refundCount = 0;
    let refundTotal = 0;
    let refundCash = 0;
    let refundCard = 0;

    for (const ev of periodEvents) {
      if (ev.type === 'cancellation') {
        cancellationCount += 1;
        cancellationTotal = Number((cancellationTotal + (Number(ev.orderTotal) || 0)).toFixed(2));
      } else if (ev.type === 'refund') {
        const amt = Math.max(0, Number(ev.refundAmount) || 0);
        refundCount += 1;
        refundTotal = Number((refundTotal + amt).toFixed(2));
        if (ev.refundMethod === 'cash') {
          refundCash = Number((refundCash + amt).toFixed(2));
        } else if (ev.refundMethod === 'card') {
          refundCard = Number((refundCard + amt).toFixed(2));
        }
      }
    }

    return {
      cancellationCount,
      cancellationTotal,
      refundCount,
      refundTotal,
      refundCash,
      refundCard,
    };
  }, [periodEvents]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodEvents.filter((ev) => {
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;
      if (!q) return true;
      const orderNumStr = `#${ev.orderNumber}`;
      return (
        orderNumStr.includes(q) ||
        String(ev.orderNumber).includes(q) ||
        ev.customerName.toLowerCase().includes(q) ||
        ev.reasonText.toLowerCase().includes(q) ||
        ev.performedBy.toLowerCase().includes(q)
      );
    });
  }, [periodEvents, searchQuery, typeFilter]);

  const periodOptions: { id: AuditPeriod; labelAr: string; labelEn: string }[] = [
    { id: 'today', labelAr: 'اليوم', labelEn: 'Today' },
    { id: 'yesterday', labelAr: 'أمس', labelEn: 'Yesterday' },
    { id: 'week', labelAr: 'آخر 7 أيام', labelEn: 'Last 7 Days' },
    { id: 'all', labelAr: 'الكل', labelEn: 'All Time' },
  ];

  const typeOptions: { id: AuditTypeFilter; labelAr: string; labelEn: string; count: number }[] = [
    { id: 'all', labelAr: 'الكل', labelEn: 'All', count: periodEvents.length },
    {
      id: 'cancellation',
      labelAr: 'الإلغاءات',
      labelEn: 'Cancellations',
      count: summary.cancellationCount,
    },
    {
      id: 'refund',
      labelAr: 'الاسترجاعات',
      labelEn: 'Refunds',
      count: summary.refundCount,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111113] flex items-center gap-2">
              <History className="w-5 h-5 text-[#111113]" />
              <span>
                {lang === 'ar' ? 'سجل الإلغاءات والاسترجاعات' : 'Cancellations & Refunds Log'}
              </span>
            </h2>
            <p className="text-xs text-[#5C5C62] mt-0.5">
              {lang === 'ar'
                ? 'سجل موثّق لجميع الطلبات الملغية والمبالغ المسترجعة مع السبب والوقت واسم المنفّذ وطريقة الاسترجاع.'
                : 'Documented audit trail of all cancelled orders and recorded refunds with reason, timestamp, actor, and refund method.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'ar' ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>

        {/* Period + Type + Search Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-[#F0F0F2]">
          <div className="flex flex-wrap items-center gap-1.5">
            {periodOptions.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#111113] text-white'
                      : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                  }`}
                >
                  {lang === 'ar' ? opt.labelAr : opt.labelEn}
                </button>
              );
            })}

            <span className="w-px h-5 bg-[#E6E6E8] mx-1 hidden sm:inline-block" />

            {typeOptions.map((opt) => {
              const active = typeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? opt.id === 'cancellation'
                        ? 'bg-[#B91C1C] text-white'
                        : opt.id === 'refund'
                        ? 'bg-[#9A3412] text-white'
                        : 'bg-[#27272A] text-white'
                      : 'bg-white text-[#5C5C62] border border-[#E6E6E8] hover:text-[#111113]'
                  }`}
                >
                  <span>{lang === 'ar' ? opt.labelAr : opt.labelEn}</span>
                  <span
                    className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-[#F4F4F5] text-[#111113]'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'بحث برقم الطلب أو السبب أو المنفّذ...'
                  : 'Search order #, reason, or user...'
              }
              className="w-full ps-8 pe-3 py-1.5 text-xs bg-[#FAFAFA] border border-[#E6E6E8] focus:border-[#111113] focus:bg-white rounded-lg outline-none text-[#111113]"
            />
          </div>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-[#FECACA] rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#991B1B] flex items-center gap-1.5">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{lang === 'ar' ? 'إجمالي الطلبات الملغية' : 'Cancelled Orders'}</span>
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="font-mono-num text-2xl font-bold text-[#991B1B]">
                {summary.cancellationCount}
              </span>
              <span className="text-xs text-[#7F1D1D] font-semibold inline-flex items-center gap-1 tabular-nums">
                <span>
                  {lang === 'ar' ? 'بقيمة' : 'Total value'} {formatMoney(summary.cancellationTotal)}
                </span>
                <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-[#FED7AA] rounded-xl p-4 sm:p-5 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#9A3412] flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>{lang === 'ar' ? 'إجمالي المبالغ المسترجعة' : 'Total Refunded Amount'}</span>
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="font-mono-num text-2xl font-bold text-[#9A3412] inline-flex items-center gap-1.5">
                <span>{formatMoney(summary.refundTotal)}</span>
                <SaudiRiyalSymbol className="h-[0.75em] w-auto" />
              </span>
              <span className="text-xs text-[#7C2D12] font-medium tabular-nums">
                {lang === 'ar'
                  ? `${summary.refundCount} عملية · كاش ${formatMoney(summary.refundCash)} · شبكة ${formatMoney(summary.refundCard)}`
                  : `${summary.refundCount} refunds · Cash ${formatMoney(summary.refundCash)} · Card ${formatMoney(summary.refundCard)}`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Audit Records List */}
      <div className="bg-white border border-[#E6E6E8] rounded-xl overflow-hidden">
        {filteredEvents.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-1.5">
            <History className="w-7 h-7 text-[#A1A1AA] mx-auto" />
            <p className="text-sm font-semibold text-[#111113]">
              {lang === 'ar'
                ? 'لا توجد عمليات إلغاء أو استرجاع مطابقة'
                : 'No matching cancellations or refunds found'}
            </p>
            <p className="text-xs text-[#71717A]">
              {lang === 'ar'
                ? 'أي طلب يتم إلغاؤه أو تسجيل استرجاع عليه سيُحفظ هنا تلقائياً مع السبب واسم المنفّذ.'
                : 'Any cancelled order or recorded refund will be logged here automatically with reason and actor.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#FAFAFA] border-b border-[#E6E6E8] text-xs font-semibold text-[#5C5C62]">
                    <th className="py-3 px-4 text-start">{lang === 'ar' ? 'الطلب' : 'Order'}</th>
                    <th className="py-3 px-4 text-start">{lang === 'ar' ? 'العملية' : 'Type'}</th>
                    <th className="py-3 px-4 text-start">{lang === 'ar' ? 'السبب' : 'Reason'}</th>
                    <th className="py-3 px-4 text-start">
                      {lang === 'ar' ? 'المبلغ وطريقة الاسترجاع' : 'Amount & Method'}
                    </th>
                    <th className="py-3 px-4 text-start">{lang === 'ar' ? 'من نفّذ' : 'By'}</th>
                    <th className="py-3 px-4 text-start">{lang === 'ar' ? 'الوقت' : 'Timestamp'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F2]">
                  {filteredEvents.map((ev) => {
                    const isRefund = ev.type === 'refund';
                    return (
                      <tr key={ev.id} className="hover:bg-[#FAFAFA] transition-colors">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="font-mono-num font-bold text-[#111113]">
                            #{ev.orderNumber}
                          </div>
                          <div className="text-xs text-[#71717A] truncate max-w-[160px]">
                            {ev.customerName}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          {isRefund ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-md bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA]">
                              <RotateCcw className="w-3 h-3" />
                              <span>{lang === 'ar' ? 'استرجاع مبلغ' : 'Refund'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold rounded-md bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]">
                              <XCircle className="w-3 h-3" />
                              <span>{lang === 'ar' ? 'إلغاء طلب' : 'Cancellation'}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top max-w-[300px]">
                          <div className="text-xs font-medium text-[#111113] leading-relaxed">
                            {ev.reasonText}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          {isRefund ? (
                            <div className="space-y-1">
                              <div className="font-mono-num text-sm font-bold text-[#9A3412] inline-flex items-center gap-1">
                                <span>{formatMoney(ev.refundAmount ?? 0)}</span>
                                <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                              </div>
                              <div className="text-[11px] font-semibold text-[#5C5C62] flex items-center gap-1">
                                {ev.refundMethod === 'cash' ? (
                                  <>
                                    <Banknote className="w-3 h-3 text-[#111113]" />
                                    <span>{lang === 'ar' ? 'استرجاع كاش' : 'Cash Refund'}</span>
                                  </>
                                ) : (
                                  <>
                                    <CreditCard className="w-3 h-3 text-[#111113]" />
                                    <span>{lang === 'ar' ? 'استرجاع شبكة' : 'Card Refund'}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="font-mono-num text-xs font-semibold text-[#71717A] inline-flex items-center gap-1">
                                <span>{formatMoney(ev.orderTotal)}</span>
                                <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                              </div>
                              <div className="text-[11px] text-[#71717A]">
                                {lang === 'ar' ? 'قيمة الطلب الملغي' : 'Cancelled order value'}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <span
                            dir="ltr"
                            className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-[#111113] bg-[#F4F4F5] px-2 py-0.5 rounded"
                          >
                            <UserIcon className="w-3 h-3 text-[#71717A]" />
                            <span>@{ev.performedBy}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap text-xs text-[#5C5C62] tabular-nums">
                          {formatRiyadhDateTime(ev.performedAt, lang)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#F0F0F2]">
              {filteredEvents.map((ev) => {
                const isRefund = ev.type === 'refund';
                return (
                  <div key={ev.id} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num text-sm font-bold text-[#111113]">
                          #{ev.orderNumber}
                        </span>
                        <span className="text-xs text-[#71717A] truncate">{ev.customerName}</span>
                      </div>
                      {isRefund ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA] shrink-0">
                          <RotateCcw className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'استرجاع' : 'Refund'}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] shrink-0">
                          <XCircle className="w-3 h-3" />
                          <span>{lang === 'ar' ? 'إلغاء' : 'Cancelled'}</span>
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-medium text-[#111113] bg-[#FAFAFA] border border-[#F0F0F2] rounded-lg px-3 py-2">
                      <span className="text-[#71717A] font-semibold">
                        {lang === 'ar' ? 'السبب: ' : 'Reason: '}
                      </span>
                      <span>{ev.reasonText}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {isRefund ? (
                        <div className="inline-flex items-center gap-2 font-semibold text-[#9A3412]">
                          <span className="font-mono-num font-bold inline-flex items-center gap-1">
                            <span>{formatMoney(ev.refundAmount ?? 0)}</span>
                            <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                          </span>
                          <span className="text-[#5C5C62] inline-flex items-center gap-1">
                            {ev.refundMethod === 'cash' ? (
                              <>
                                <Banknote className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'كاش' : 'Cash'}</span>
                              </>
                            ) : (
                              <>
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>{lang === 'ar' ? 'شبكة' : 'Card'}</span>
                              </>
                            )}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[#71717A] inline-flex items-center gap-1">
                          <span>{lang === 'ar' ? 'قيمة الطلب:' : 'Order total:'}</span>
                          <span className="font-mono-num font-semibold">
                            {formatMoney(ev.orderTotal)}
                          </span>
                          <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                        </span>
                      )}

                      <span
                        dir="ltr"
                        className="font-mono text-[11px] font-semibold text-[#111113] bg-[#F4F4F5] px-2 py-0.5 rounded"
                      >
                        @{ev.performedBy}
                      </span>
                    </div>

                    <div className="text-[11px] text-[#71717A] tabular-nums">
                      {formatRiyadhDateTime(ev.performedAt, lang)}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

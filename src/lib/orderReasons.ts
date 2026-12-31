import type {
  CancellationReasonCode,
  CustomerOrder,
  Language,
  RefundReasonCode,
} from '../types/menu';

export interface PresetReasonOption<T extends string> {
  code: T;
  labelAr: string;
  labelEn: string;
}

export const ORDER_CANCELLATION_REASONS: PresetReasonOption<CancellationReasonCode>[] = [
  {
    code: 'customer_request',
    labelAr: 'طلب العميل الإلغاء',
    labelEn: 'Customer requested cancellation',
  },
  {
    code: 'item_unavailable',
    labelAr: 'نفاد صنف من الطلب',
    labelEn: 'Item out of stock / unavailable',
  },
  {
    code: 'duplicate_order',
    labelAr: 'طلب مكرر بالخطأ',
    labelEn: 'Duplicate order',
  },
  {
    code: 'wrong_order',
    labelAr: 'خطأ في إدخال الطلب',
    labelEn: 'Wrong order entered',
  },
  {
    code: 'no_show',
    labelAr: 'لم يحضر العميل للاستلام',
    labelEn: 'Customer did not show up',
  },
  {
    code: 'other',
    labelAr: 'سبب آخر',
    labelEn: 'Other reason',
  },
];

export const ORDER_REFUND_REASONS: PresetReasonOption<RefundReasonCode>[] = [
  {
    code: 'order_cancelled',
    labelAr: 'إلغاء الطلب بعد الدفع',
    labelEn: 'Order cancelled after payment',
  },
  {
    code: 'customer_dissatisfied',
    labelAr: 'ملاحظة من العميل على الطلب',
    labelEn: 'Customer issue with order',
  },
  {
    code: 'item_missing',
    labelAr: 'نقص أو خطأ في صنف',
    labelEn: 'Missing or wrong item',
  },
  {
    code: 'duplicate_charge',
    labelAr: 'تكرار في الدفع',
    labelEn: 'Duplicate payment',
  },
  {
    code: 'other',
    labelAr: 'سبب آخر',
    labelEn: 'Other reason',
  },
];

export function getCancellationReasonLabel(
  code: CancellationReasonCode,
  lang: Language
): string {
  const found = ORDER_CANCELLATION_REASONS.find((r) => r.code === code);
  if (!found) return '';
  return lang === 'ar' ? found.labelAr : found.labelEn;
}

export function getRefundReasonLabel(code: RefundReasonCode, lang: Language): string {
  const found = ORDER_REFUND_REASONS.find((r) => r.code === code);
  if (!found) return '';
  return lang === 'ar' ? found.labelAr : found.labelEn;
}

export function getOrderRefundedAmount(order: CustomerOrder): number {
  if (Array.isArray(order.refunds) && order.refunds.length > 0) {
    const sum = order.refunds.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    return Math.max(0, Math.round(sum * 100) / 100);
  }
  const direct = Number(order.refundedAmount) || 0;
  return Math.max(0, Math.round(direct * 100) / 100);
}

export function isOrderPaidForRefund(order: CustomerOrder): boolean {
  return order.paymentStatus === 'paid' || order.status === 'completed';
}

export function getOrderRemainingRefundable(order: CustomerOrder): number {
  if (!isOrderPaidForRefund(order)) return 0;
  const refunded = getOrderRefundedAmount(order);
  return Math.max(0, Math.round((order.totalAmount - refunded) * 100) / 100);
}

export function formatRiyadhDateTime(iso: string, lang: Language): string {
  try {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-US', {
      timeZone: 'Asia/Riyadh',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '';
  }
}

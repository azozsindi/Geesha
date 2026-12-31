import type {
  CancelOrderDetails,
  CreateManualOrderPayload,
  CreateOrderPayload,
  CustomerOrder,
  LoyaltyMemberProfile,
  OrderAuditEvent,
  OrderStatus,
  RecordOrderRefundPayload,
  SubmittedOrderReceipt,
} from '../types/menu';
import { getAuthToken, getCurrentAdminUser, signOutAdmin } from './authClient';
import { getLoyaltyToken } from './loyaltyClient';

async function parseJson<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error('API_UNAVAILABLE');
  }
  return (await res.json()) as T;
}

export async function submitCustomerOrder(
  payload: CreateOrderPayload
): Promise<SubmittedOrderReceipt> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const loyaltyToken = getLoyaltyToken();
  if (loyaltyToken) {
    headers['X-Loyalty-Token'] = loyaltyToken;
  }

  const res = await fetch('/api/orders', {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  });
  const data = await parseJson<SubmittedOrderReceipt & { error?: string }>(res);
  if (!res.ok || !data.order) {
    throw new Error(data.error || 'ORDER_FAILED');
  }
  return {
    order: data.order,
    trackingToken: data.trackingToken,
    loyaltyMember: data.loyaltyMember ?? null,
  };
}

export async function fetchOrderTrackingStatus(
  orderId: string,
  trackingToken: string
): Promise<{ id: string; orderNumber: number; status: OrderStatus; updatedAt: string }> {
  const res = await fetch(
    `/api/orders/${encodeURIComponent(orderId)}/status?token=${encodeURIComponent(trackingToken)}`,
    { cache: 'no-store' }
  );
  const data = await parseJson<{
    id: string;
    orderNumber: number;
    status: OrderStatus;
    updatedAt: string;
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'ORDER_NOT_FOUND');
  }
  return data;
}

async function adminOrderFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  if (!token && !getCurrentAdminUser()) throw new Error('UNAUTHORIZED');
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 401) {
    signOutAdmin();
    throw new Error('SESSION_EXPIRED');
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `HTTP_${res.status}`);
  }
  return res;
}

export async function fetchAdminOrders(): Promise<{
  orders: CustomerOrder[];
  auditLog: OrderAuditEvent[];
  activeCount: number;
  newCount: number;
  ephemeralStorage?: boolean;
}> {
  const res = await adminOrderFetch('/api/admin/orders', { cache: 'no-store' });
  const data = await parseJson<{
    orders: CustomerOrder[];
    auditLog?: OrderAuditEvent[];
    activeCount: number;
    newCount: number;
    ephemeralStorage?: boolean;
  }>(res);
  return {
    ...data,
    auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
  };
}

export async function createAdminManualOrder(
  payload: CreateManualOrderPayload
): Promise<{
  order: CustomerOrder;
  loyaltyMember: LoyaltyMemberProfile | null;
  loyaltyMemberCreated: boolean;
}> {
  const res = await adminOrderFetch('/api/admin/orders/manual', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseJson<{
    order: CustomerOrder;
    loyaltyMember: LoyaltyMemberProfile | null;
    loyaltyMemberCreated: boolean;
  }>(res);
}

export async function updateAdminOrderStatus(
  orderId: string,
  status: OrderStatus,
  cancelDetails?: CancelOrderDetails
): Promise<{ order: CustomerOrder; auditEvent?: OrderAuditEvent | null }> {
  const body: Record<string, unknown> = { status };
  if (status === 'cancelled' && cancelDetails) {
    body.cancellationReasonCode = cancelDetails.reasonCode;
    body.cancellationReason = cancelDetails.reasonText;
  }
  const res = await adminOrderFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  const data = await parseJson<{ order: CustomerOrder; auditEvent?: OrderAuditEvent | null }>(res);
  return { order: data.order, auditEvent: data.auditEvent ?? null };
}

export async function recordAdminOrderRefund(
  orderId: string,
  payload: RecordOrderRefundPayload
): Promise<{ order: CustomerOrder; auditEvent?: OrderAuditEvent | null }> {
  const res = await adminOrderFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/refund`, {
    method: 'POST',
    body: JSON.stringify({
      amount: payload.amount,
      method: payload.method,
      reasonCode: payload.reasonCode,
      reasonText: payload.reasonText,
    }),
  });
  const data = await parseJson<{ order: CustomerOrder; auditEvent?: OrderAuditEvent | null }>(res);
  return { order: data.order, auditEvent: data.auditEvent ?? null };
}

export async function deleteAdminOrder(orderId: string): Promise<void> {
  await adminOrderFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'DELETE',
  });
}

export async function clearCompletedAdminOrders(): Promise<void> {
  await adminOrderFetch('/api/admin/orders/clear-completed', {
    method: 'POST',
  });
}

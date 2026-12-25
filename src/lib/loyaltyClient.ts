import type {
  Language,
  LoyaltyConfigStatus,
  LoyaltyMemberProfile,
} from '../types/menu';
import { getAuthToken, getCurrentAdminUser, signOutAdmin } from './authClient';

// Kept strictly in JS memory (never localStorage/sessionStorage).
// Persistent browser session relies on the server's HttpOnly cookie.
let inMemoryLoyaltyToken: string | null = null;

export function getLoyaltyToken(): string | null {
  return inMemoryLoyaltyToken;
}

export function clearInMemoryLoyaltyToken(): void {
  inMemoryLoyaltyToken = null;
}

async function parseJson<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error('API_UNAVAILABLE');
  }
  return (await res.json()) as T;
}

function buildLoyaltyHeaders(includeJson = false): HeadersInit {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryLoyaltyToken) {
    headers['X-Loyalty-Token'] = inMemoryLoyaltyToken;
  }
  return headers;
}

export async function fetchLoyaltyStatus(): Promise<
  LoyaltyConfigStatus & { stampsRequired: number }
> {
  const res = await fetch('/api/loyalty/status', { cache: 'no-store' });
  const data = await parseJson<LoyaltyConfigStatus & { stampsRequired: number }>(res);
  if (!res.ok) {
    throw new Error('LOYALTY_STATUS_FAILED');
  }
  return data;
}

export async function fetchMyLoyaltyProfile(): Promise<LoyaltyMemberProfile | null> {
  try {
    const res = await fetch('/api/loyalty/me', {
      headers: buildLoyaltyHeaders(false),
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await parseJson<{
      authenticated: boolean;
      member: LoyaltyMemberProfile | null;
    }>(res);
    return data.authenticated ? data.member : null;
  } catch {
    return null;
  }
}

export interface StartLoyaltyOtpResult {
  verificationId: string;
  phone: string;
  cooldownSec: number;
  mode: 'live' | 'test';
}

export class LoyaltyClientError extends Error {
  code: string;
  retryAfterSec?: number;

  constructor(code: string, retryAfterSec?: number) {
    super(code);
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export async function startLoyaltyOtp(
  phone: string,
  lang: Language
): Promise<StartLoyaltyOtpResult> {
  const res = await fetch('/api/loyalty/otp/start', {
    method: 'POST',
    headers: buildLoyaltyHeaders(true),
    credentials: 'same-origin',
    body: JSON.stringify({ phone, lang }),
  });
  const data = await parseJson<
    Partial<StartLoyaltyOtpResult> & { error?: string; retryAfterSec?: number }
  >(res);
  if (!res.ok || !data.verificationId || !data.phone) {
    throw new LoyaltyClientError(data.error || 'TAWKED_SEND_FAILED', data.retryAfterSec);
  }
  return {
    verificationId: data.verificationId,
    phone: data.phone,
    cooldownSec: data.cooldownSec ?? 60,
    mode: data.mode ?? 'live',
  };
}

export async function verifyLoyaltyOtp(
  verificationId: string,
  code: string,
  name?: string
): Promise<LoyaltyMemberProfile> {
  const res = await fetch('/api/loyalty/otp/verify', {
    method: 'POST',
    headers: buildLoyaltyHeaders(true),
    credentials: 'same-origin',
    body: JSON.stringify({ verificationId, code, name }),
  });
  const data = await parseJson<{
    member?: LoyaltyMemberProfile;
    token?: string;
    error?: string;
  }>(res);
  if (!res.ok || !data.member) {
    throw new LoyaltyClientError(data.error || 'INCORRECT_OTP_CODE');
  }
  if (typeof data.token === 'string' && data.token) {
    inMemoryLoyaltyToken = data.token;
  }
  return data.member;
}

export async function logoutLoyalty(): Promise<void> {
  inMemoryLoyaltyToken = null;
  try {
    await fetch('/api/loyalty/logout', {
      method: 'POST',
      headers: buildLoyaltyHeaders(false),
      credentials: 'same-origin',
    });
  } catch {
    // Ignore network errors during logout
  }
}

export interface AdminLoyaltyOverview {
  config: LoyaltyConfigStatus;
  stampsRequired: number;
  totalMembers: number;
  totalStampsIssued: number;
  totalFreeCupsAvailable: number;
  totalFreeCupsRedeemed: number;
  members: LoyaltyMemberProfile[];
}

export async function fetchAdminLoyaltyOverview(): Promise<AdminLoyaltyOverview> {
  const token = getAuthToken();
  if (!token && !getCurrentAdminUser()) throw new Error('UNAUTHORIZED');
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch('/api/admin/loyalty', {
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) {
    signOutAdmin();
    throw new Error('SESSION_EXPIRED');
  }
  const data = await parseJson<AdminLoyaltyOverview & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || `HTTP_${res.status}`);
  }
  return data;
}

export async function updateAdminLoyaltyMemberName(
  phone: string,
  name: string
): Promise<LoyaltyMemberProfile> {
  const token = getAuthToken();
  if (!token && !getCurrentAdminUser()) throw new Error('UNAUTHORIZED');
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`/api/admin/loyalty/members/${encodeURIComponent(phone)}`, {
    method: 'PATCH',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify({ name }),
  });
  if (res.status === 401) {
    signOutAdmin();
    throw new Error('SESSION_EXPIRED');
  }
  const data = await parseJson<{ member?: LoyaltyMemberProfile; error?: string }>(res);
  if (!res.ok || !data.member) {
    throw new Error(data.error || `HTTP_${res.status}`);
  }
  return data.member;
}

export interface AdminLoyaltyLookupResult {
  phone: string;
  exists: boolean;
  member: LoyaltyMemberProfile | null;
  stampsRequired: number;
}

export async function lookupAdminLoyaltyMember(
  phone: string
): Promise<AdminLoyaltyLookupResult> {
  const token = getAuthToken();
  if (!token && !getCurrentAdminUser()) throw new Error('UNAUTHORIZED');
  const headers = new Headers();
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`/api/admin/loyalty/lookup?phone=${encodeURIComponent(phone)}`, {
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) {
    signOutAdmin();
    throw new Error('SESSION_EXPIRED');
  }
  const data = await parseJson<AdminLoyaltyLookupResult & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || `HTTP_${res.status}`);
  }
  return data;
}

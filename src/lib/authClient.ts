import type { AdminAuthStatus, AdminUser } from '../types/menu';

// In-memory Bearer token + server-managed HttpOnly session cookie (never persisted to localStorage)
let sessionToken: string | null = null;
let currentUser: AdminUser | null = null;
const authListeners = new Set<(user: AdminUser | null) => void>();

function notifyAuthListeners(): void {
  for (const listener of authListeners) {
    listener(currentUser);
  }
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export function getCurrentAdminUser(): AdminUser | null {
  return currentUser;
}

export function subscribeAdminAuth(listener: (user: AdminUser | null) => void): () => void {
  authListeners.add(listener);
  listener(currentUser);
  return () => {
    authListeners.delete(listener);
  };
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new Error('API_UNAVAILABLE');
  }
  return (await res.json()) as T;
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/auth/status', {
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'API_UNAVAILABLE' : 'AUTH_STATUS_FAILED');
  }
  return parseJsonResponse<AdminAuthStatus>(res);
}

export async function restoreAdminSession(): Promise<AdminUser | null> {
  try {
    const headers: Record<string, string> = {};
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }
    const res = await fetch('/api/auth/me', {
      headers,
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await parseJsonResponse<{ user?: AdminUser }>(res);
    if (data.user) {
      currentUser = data.user;
      notifyAuthListeners();
      return data.user;
    }
    return null;
  } catch {
    return null;
  }
}

export async function claimFirstRunAdmin(
  username: string,
  password: string
): Promise<{ user: AdminUser; recoveryCode: string | null }> {
  const res = await fetch('/api/auth/claim', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonResponse<{
    token?: string;
    user?: AdminUser;
    recoveryCode?: string;
    error?: string;
  }>(res);
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'CLAIM_FAILED');
  }
  sessionToken = data.token;
  currentUser = data.user;
  notifyAuthListeners();
  return { user: data.user, recoveryCode: data.recoveryCode ?? null };
}

export async function signInAdminWithCredentials(
  username: string,
  password: string
): Promise<AdminUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonResponse<{
    token?: string;
    user?: AdminUser;
    error?: string;
  }>(res);
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'INVALID_CREDENTIALS');
  }
  sessionToken = data.token;
  currentUser = data.user;
  notifyAuthListeners();
  return data.user;
}

export async function resetAdminPasswordWithRecovery(
  recoveryCode: string,
  newPassword: string
): Promise<{ user: AdminUser; recoveryCode: string | null }> {
  const res = await fetch('/api/auth/reset', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ recoveryCode, newPassword }),
  });
  const data = await parseJsonResponse<{
    token?: string;
    user?: AdminUser;
    recoveryCode?: string;
    error?: string;
  }>(res);
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'INVALID_RECOVERY_CODE');
  }
  sessionToken = data.token;
  currentUser = data.user;
  notifyAuthListeners();
  return { user: data.user, recoveryCode: data.recoveryCode ?? null };
}

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ recoveryCode: string | null }> {
  if (!sessionToken && !currentUser) throw new Error('UNAUTHORIZED');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await parseJsonResponse<{
    token?: string;
    user?: AdminUser;
    recoveryCode?: string;
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'PASSWORD_CHANGE_FAILED');
  }
  if (data.token) {
    sessionToken = data.token;
  }
  if (data.user) {
    currentUser = data.user;
    notifyAuthListeners();
  }
  return { recoveryCode: data.recoveryCode ?? null };
}

export function signOutAdmin(): void {
  sessionToken = null;
  currentUser = null;
  notifyAuthListeners();
  void fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  }).catch(() => {
    // Ignore logout network errors
  });
}

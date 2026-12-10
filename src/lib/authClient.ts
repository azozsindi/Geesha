import type { AdminAuthStatus, AdminUser } from '../types/menu';

// In-memory Bearer token only (never persisted to localStorage or sessionStorage)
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
  const res = await fetch('/api/auth/status');
  if (!res.ok) {
    throw new Error(res.status === 404 ? 'API_UNAVAILABLE' : 'AUTH_STATUS_FAILED');
  }
  return parseJsonResponse<AdminAuthStatus>(res);
}

export async function claimFirstRunAdmin(
  username: string,
  password: string
): Promise<AdminUser> {
  const res = await fetch('/api/auth/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await parseJsonResponse<{
    token?: string;
    user?: AdminUser;
    error?: string;
  }>(res);
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'CLAIM_FAILED');
  }
  sessionToken = data.token;
  currentUser = data.user;
  notifyAuthListeners();
  return data.user;
}

export async function signInAdminWithCredentials(
  username: string,
  password: string
): Promise<AdminUser> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!sessionToken) throw new Error('UNAUTHORIZED');
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await parseJsonResponse<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'PASSWORD_CHANGE_FAILED');
  }
}

export function signOutAdmin(): void {
  sessionToken = null;
  currentUser = null;
  notifyAuthListeners();
}

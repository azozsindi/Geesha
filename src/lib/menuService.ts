import type {
  MenuCategory,
  MenuModifier,
  MenuProduct,
  MenuSettings,
} from '../types/menu';
import { getAuthToken, getCurrentAdminUser, signOutAdmin } from './authClient';

interface CatalogPayload {
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  settings: MenuSettings | null;
}

const publishedListeners = new Set<() => void>();
const draftListeners = new Set<() => void>();

function triggerPublishedRefresh(): void {
  for (const fn of publishedListeners) fn();
}

function triggerDraftRefresh(): void {
  for (const fn of draftListeners) fn();
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  if (!token && !getCurrentAdminUser()) {
    throw new Error('UNAUTHORIZED');
  }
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
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }
  return res;
}

// ============================================================================
// Live Subscriptions — Public Published Menu (Zero Login Required)
// ============================================================================

const PUBLISHED_CACHE_KEY = 'geesha_published_menu_cache_v2';

export interface CachedPublishedMenu {
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  settings: MenuSettings | null;
}

export function readCachedPublishedMenu(): CachedPublishedMenu | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLISHED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPublishedMenu;
    if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.products)) {
      return null;
    }
    // Discard stale cache if any product still carries a legacy base64 image
    if (parsed.products.some((p) => typeof p.imageUrl === 'string' && p.imageUrl.startsWith('data:image/'))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedPublishedMenu(payload: CachedPublishedMenu): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PUBLISHED_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribePublishedMenu(callbacks: {
  onCategories: (cats: MenuCategory[]) => void;
  onProducts: (prods: MenuProduct[]) => void;
  onModifiers: (mods: MenuModifier[]) => void;
  onSettings: (settings: MenuSettings | null) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}): () => void {
  let active = true;
  let lastVersion: number | null = null;
  let lastPayloadFingerprint = '';
  let lastCheckedAt = 0;

  const load = async (forceApply = false) => {
    lastCheckedAt = Date.now();
    try {
      const res = await fetch('/api/menu/published', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as CatalogPayload & { publishedVersion?: number };
      if (!active) return;

      const nextVersion =
        typeof data.publishedVersion === 'number'
          ? data.publishedVersion
          : data.settings?.publishedVersion ?? null;
      const fingerprint = `${nextVersion ?? ''}:${data.settings?.updatedAt ?? ''}:${
        (data.products ?? []).length
      }:${(data.categories ?? []).length}`;

      if (
        forceApply ||
        lastVersion === null ||
        nextVersion !== lastVersion ||
        fingerprint !== lastPayloadFingerprint
      ) {
        lastVersion = nextVersion;
        lastPayloadFingerprint = fingerprint;
        const cats = data.categories ?? [];
        const prods = data.products ?? [];
        const mods = data.modifiers ?? [];
        const sets = data.settings ?? null;
        callbacks.onCategories(cats);
        callbacks.onProducts(prods);
        callbacks.onModifiers(mods);
        callbacks.onSettings(sets);
        writeCachedPublishedMenu({
          categories: cats,
          products: prods,
          modifiers: mods,
          settings: sets,
        });
      }
      callbacks.onReady?.();
    } catch (err) {
      if (!active) return;
      callbacks.onError?.(err);
      // Mark ready so CustomerMenuView falls back seamlessly to built-in official menu
      callbacks.onReady?.();
    }
  };

  const refresh = () => {
    void load(true);
  };

  const handleVisibilityRefresh = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (Date.now() - lastCheckedAt < 8000) return;
    void load(false);
  };

  publishedListeners.add(refresh);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityRefresh);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleVisibilityRefresh);
  }
  void load(true);

  return () => {
    active = false;
    publishedListeners.delete(refresh);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleVisibilityRefresh);
    }
  };
}

// ============================================================================
// Live Subscriptions — Admin Working Draft (Authenticated Admin Only)
// ============================================================================

export function subscribeAdminDraft(callbacks: {
  onCategories: (cats: MenuCategory[]) => void;
  onProducts: (prods: MenuProduct[]) => void;
  onModifiers: (mods: MenuModifier[]) => void;
  onSettings: (settings: MenuSettings | null) => void;
  onReady?: () => void;
}): () => void {
  let active = true;

  const load = async () => {
    try {
      const res = await adminFetch('/api/admin/draft', { cache: 'no-store' });
      const data = (await res.json()) as CatalogPayload;
      if (!active) return;
      callbacks.onCategories(data.categories ?? []);
      callbacks.onProducts(data.products ?? []);
      callbacks.onModifiers(data.modifiers ?? []);
      callbacks.onSettings(data.settings ?? null);
      callbacks.onReady?.();
    } catch {
      if (!active) return;
      callbacks.onReady?.();
    }
  };

  const refresh = () => {
    void load();
  };

  draftListeners.add(refresh);
  void load();

  return () => {
    active = false;
    draftListeners.delete(refresh);
  };
}

// ============================================================================
// Category CRUD
// ============================================================================

export async function createCategory(
  input: Omit<MenuCategory, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  _adminUid?: string
): Promise<string> {
  const res = await adminFetch('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { id: string };
  triggerDraftRefresh();
  return data.id;
}

export async function updateCategory(
  categoryId: string,
  updates: Partial<Omit<MenuCategory, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  _adminUid?: string
): Promise<void> {
  await adminFetch(`/api/admin/categories/${encodeURIComponent(categoryId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  triggerDraftRefresh();
}

export async function deleteCategory(categoryId: string, _adminUid?: string): Promise<void> {
  await adminFetch(`/api/admin/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
  });
  triggerDraftRefresh();
}

export async function swapCategoryOrder(
  catA: MenuCategory,
  catB: MenuCategory,
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/categories/swap', {
    method: 'POST',
    body: JSON.stringify({ idA: catA.id, idB: catB.id }),
  });
  triggerDraftRefresh();
}

// ============================================================================
// Product CRUD
// ============================================================================

export async function createProduct(
  input: Omit<MenuProduct, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  _adminUid?: string
): Promise<string> {
  const res = await adminFetch('/api/admin/products', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { id: string };
  triggerDraftRefresh();
  return data.id;
}

export async function updateProduct(
  productId: string,
  updates: Partial<Omit<MenuProduct, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  _adminUid?: string
): Promise<void> {
  await adminFetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  triggerDraftRefresh();
}

export async function deleteProduct(productId: string, _adminUid?: string): Promise<void> {
  await adminFetch(`/api/admin/products/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
  triggerDraftRefresh();
}

export async function swapProductOrder(
  prodA: MenuProduct,
  prodB: MenuProduct,
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/products/swap', {
    method: 'POST',
    body: JSON.stringify({ idA: prodA.id, idB: prodB.id }),
  });
  triggerDraftRefresh();
}

// ============================================================================
// Modifier CRUD
// ============================================================================

export async function createModifier(
  input: Omit<MenuModifier, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  _adminUid?: string
): Promise<string> {
  const res = await adminFetch('/api/admin/modifiers', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as { id: string };
  triggerDraftRefresh();
  return data.id;
}

export async function updateModifier(
  modifierId: string,
  updates: Partial<Omit<MenuModifier, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  _adminUid?: string
): Promise<void> {
  await adminFetch(`/api/admin/modifiers/${encodeURIComponent(modifierId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  triggerDraftRefresh();
}

export async function deleteModifier(modifierId: string, _adminUid?: string): Promise<void> {
  await adminFetch(`/api/admin/modifiers/${encodeURIComponent(modifierId)}`, {
    method: 'DELETE',
  });
  triggerDraftRefresh();
}

// ============================================================================
// Settings Update, Publish Draft -> Live, & Restore Operations
// ============================================================================

export async function updateDefaultToppingPrice(
  price: number,
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/settings/topping-price', {
    method: 'PATCH',
    body: JSON.stringify({ price }),
  });
  triggerDraftRefresh();
}

export async function updateStoreContactSettings(
  updates: {
    contactPhone?: string;
    whatsappNumber?: string;
    locationAr?: string;
    locationEn?: string;
    mapsUrl?: string;
    workingHoursAr?: string;
    workingHoursEn?: string;
    instagramHandle?: string;
    tiktokHandle?: string;
    snapchatHandle?: string;
  },
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/settings/store-info', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  triggerDraftRefresh();
  triggerPublishedRefresh();
}

export async function updateAutoPrintSetting(enabled: boolean): Promise<boolean> {
  const res = await adminFetch('/api/admin/settings/auto-print', {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
  const data = (await res.json()) as { autoPrintThermalReceipt?: boolean };
  triggerDraftRefresh();
  return data.autoPrintThermalReceipt ?? enabled;
}

export async function updatePromoBoardSettings(
  promoBoard: NonNullable<MenuSettings['promoBoard']>
): Promise<NonNullable<MenuSettings['promoBoard']>> {
  const res = await adminFetch('/api/admin/settings/promo-board', {
    method: 'PATCH',
    body: JSON.stringify(promoBoard),
  });
  const data = (await res.json()) as {
    promoBoard?: NonNullable<MenuSettings['promoBoard']>;
  };
  triggerDraftRefresh();
  triggerPublishedRefresh();
  return data.promoBoard ?? promoBoard;
}

export async function publishDraftToLive(
  _draftCategories: MenuCategory[],
  _draftProducts: MenuProduct[],
  _draftModifiers: MenuModifier[],
  _currentSettings: MenuSettings | null,
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/publish', { method: 'POST' });
  triggerDraftRefresh();
  triggerPublishedRefresh();
}

export async function restoreDraftFromPublished(_adminUid?: string): Promise<void> {
  await adminFetch('/api/admin/restore-published', { method: 'POST' });
  triggerDraftRefresh();
}

export async function restoreFactoryDefaults(
  _currentSettings: MenuSettings | null,
  _adminUid?: string
): Promise<void> {
  await adminFetch('/api/admin/restore-defaults', { method: 'POST' });
  triggerDraftRefresh();
  triggerPublishedRefresh();
}

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  SCHEMA_LIMITS,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type MenuSettings,
} from '../types/menu';
import {
  buildDefaultCategories,
  buildDefaultModifiers,
  buildDefaultProducts,
  buildDefaultSettings,
} from '../data/defaultMenu';
import { db, handleFirestoreError, OperationType } from './firebase';

function clampString(val: string | undefined | null, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function clampOptionalNumber(val: number | null | undefined, min: number, max: number): number | null {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  return Math.min(max, Math.max(min, Number(val)));
}

export function generateSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 8);
  const tsPart = Date.now().toString(36);
  const raw = `${prefix}_${tsPart}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return raw.slice(0, SCHEMA_LIMITS.ID_MAX);
}

function sanitizeCategoryPayload(cat: MenuCategory, ownerUid: string) {
  return {
    id: cat.id,
    nameAr: clampString(cat.nameAr, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'قسم',
    nameEn: clampString(cat.nameEn, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'Category',
    subtitleAr: clampString(cat.subtitleAr, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX),
    subtitleEn: clampString(cat.subtitleEn, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX),
    imageUrl: (cat.imageUrl ?? '').slice(0, SCHEMA_LIMITS.IMAGE_URL_MAX),
    sortOrder: Math.max(0, Math.min(10000, Number(cat.sortOrder) || 0)),
    visible: Boolean(cat.visible),
    ownerUid,
  };
}

function sanitizeProductPayload(prod: MenuProduct, ownerUid: string) {
  return {
    id: prod.id,
    categoryId: prod.categoryId,
    nameAr: clampString(prod.nameAr, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج',
    nameEn: clampString(prod.nameEn, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Product',
    descriptionAr: clampString(prod.descriptionAr, SCHEMA_LIMITS.PRODUCT_DESC_MAX),
    descriptionEn: clampString(prod.descriptionEn, SCHEMA_LIMITS.PRODUCT_DESC_MAX),
    price: clampOptionalNumber(prod.price, 0, SCHEMA_LIMITS.PRICE_MAX),
    volumeMl: clampOptionalNumber(prod.volumeMl, 1, SCHEMA_LIMITS.VOLUME_MAX),
    volumeApprox: Boolean(prod.volumeApprox),
    imageUrl: (prod.imageUrl ?? '').slice(0, SCHEMA_LIMITS.IMAGE_URL_MAX),
    isPlaceholderImage: Boolean(prod.isPlaceholderImage || !prod.imageUrl),
    available: Boolean(prod.available),
    visible: Boolean(prod.visible),
    isApproved: Boolean(prod.isApproved),
    needsNameReview: Boolean(prod.needsNameReview),
    supportsModifiers: Boolean(prod.supportsModifiers),
    sortOrder: Math.max(0, Math.min(10000, Number(prod.sortOrder) || 0)),
    ownerUid,
  };
}

function sanitizeModifierPayload(mod: MenuModifier, ownerUid: string) {
  const validIds = (mod.productIds || [])
    .filter((id) => SCHEMA_LIMITS.ID_REGEX.test(id))
    .slice(0, SCHEMA_LIMITS.MODIFIER_PRODUCT_IDS_MAX);
  return {
    id: mod.id,
    type: mod.type,
    nameAr: clampString(mod.nameAr, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'خيار',
    nameEn: clampString(mod.nameEn, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'Option',
    price: clampOptionalNumber(mod.price, 0, 10000),
    productIds: validIds,
    active: Boolean(mod.active),
    isApproved: Boolean(mod.isApproved),
    sortOrder: Math.max(0, Math.min(10000, Number(mod.sortOrder) || 0)),
    ownerUid,
  };
}

// ============================================================================
// Admin Role Verification
// ============================================================================

export async function verifyIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    // Ensure bootstrapped admin record exists in /admins/{uid}
    try {
      const ref = doc(db, 'admins', user.uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          email: clampString(user.email, 200),
          displayName: clampString(user.displayName || 'QISHA Owner', 120),
          role: 'owner',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Bootstrapped email is already verified by Firestore rules even if write fails
    }
    return true;
  }

  try {
    const adminRef = doc(db, 'admins', user.uid);
    const snap = await getDoc(adminRef);
    return snap.exists();
  } catch {
    return false;
  }
}

// ============================================================================
// Real-time Subscriptions — Public Published Menu (Zero Login Required)
// ============================================================================

export function subscribePublishedMenu(callbacks: {
  onCategories: (cats: MenuCategory[]) => void;
  onProducts: (prods: MenuProduct[]) => void;
  onModifiers: (mods: MenuModifier[]) => void;
  onSettings: (settings: MenuSettings | null) => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  let readyFlags = { c: false, p: false, m: false, s: false };
  const checkReady = () => {
    if (readyFlags.c && readyFlags.p && readyFlags.m && readyFlags.s) {
      callbacks.onReady?.();
    }
  };

  const unsubCats = onSnapshot(
    query(collection(db, 'published_categories'), where('visible', '==', true)),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuCategory)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onCategories(items);
      readyFlags.c = true;
      checkReady();
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, 'published_categories');
    }
  );

  const unsubProds = onSnapshot(
    query(
      collection(db, 'published_products'),
      where('visible', '==', true),
      where('isApproved', '==', true)
    ),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuProduct)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onProducts(items);
      readyFlags.p = true;
      checkReady();
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, 'published_products');
    }
  );

  const unsubMods = onSnapshot(
    query(
      collection(db, 'published_modifiers'),
      where('active', '==', true),
      where('isApproved', '==', true)
    ),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuModifier)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onModifiers(items);
      readyFlags.m = true;
      checkReady();
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.LIST, 'published_modifiers');
    }
  );

  const unsubSettings = onSnapshot(
    doc(db, 'menu_settings', 'main'),
    (snap) => {
      callbacks.onSettings(snap.exists() ? (snap.data() as MenuSettings) : null);
      readyFlags.s = true;
      checkReady();
    },
    (err) => {
      callbacks.onError?.(err);
      handleFirestoreError(err, OperationType.GET, 'menu_settings/main');
    }
  );

  return () => {
    unsubCats();
    unsubProds();
    unsubMods();
    unsubSettings();
  };
}

// ============================================================================
// Real-time Subscriptions — Admin Working Draft (Authenticated Admin Only)
// ============================================================================

export function subscribeAdminDraft(callbacks: {
  onCategories: (cats: MenuCategory[]) => void;
  onProducts: (prods: MenuProduct[]) => void;
  onModifiers: (mods: MenuModifier[]) => void;
  onSettings: (settings: MenuSettings | null) => void;
  onReady?: () => void;
}): Unsubscribe {
  const readyFlags = { c: false, p: false, m: false, s: false };
  const checkReady = () => {
    if (readyFlags.c && readyFlags.p && readyFlags.m && readyFlags.s) {
      callbacks.onReady?.();
    }
  };

  const unsubCats = onSnapshot(
    collection(db, 'categories'),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuCategory)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onCategories(items);
      readyFlags.c = true;
      checkReady();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'categories')
  );

  const unsubProds = onSnapshot(
    collection(db, 'products'),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuProduct)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onProducts(items);
      readyFlags.p = true;
      checkReady();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'products')
  );

  const unsubMods = onSnapshot(
    collection(db, 'modifiers'),
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MenuModifier)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      callbacks.onModifiers(items);
      readyFlags.m = true;
      checkReady();
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'modifiers')
  );

  const unsubSettings = onSnapshot(
    doc(db, 'menu_settings', 'main'),
    (snap) => {
      callbacks.onSettings(snap.exists() ? (snap.data() as MenuSettings) : null);
      readyFlags.s = true;
      checkReady();
    },
    (err) => handleFirestoreError(err, OperationType.GET, 'menu_settings/main')
  );

  return () => {
    unsubCats();
    unsubProds();
    unsubMods();
    unsubSettings();
  };
}

// ============================================================================
// Initial Seeding & Restore
// ============================================================================

export async function ensureCatalogSeeded(adminUid: string): Promise<void> {
  try {
    const settingsRef = doc(db, 'menu_settings', 'main');
    const settingsSnap = await getDoc(settingsRef);
    if (settingsSnap.exists()) return;

    const batch = writeBatch(db);
    const categories = buildDefaultCategories(adminUid);
    const products = buildDefaultProducts(adminUid);
    const modifiers = buildDefaultModifiers(adminUid);
    const settings = buildDefaultSettings(adminUid);

    for (const cat of categories) {
      const payload = {
        ...sanitizeCategoryPayload(cat, adminUid),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'categories', cat.id), payload);
      batch.set(doc(db, 'published_categories', cat.id), payload);
    }

    for (const prod of products) {
      const payload = {
        ...sanitizeProductPayload(prod, adminUid),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'products', prod.id), payload);
      batch.set(doc(db, 'published_products', prod.id), payload);
    }

    for (const mod of modifiers) {
      const payload = {
        ...sanitizeModifierPayload(mod, adminUid),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'modifiers', mod.id), payload);
      batch.set(doc(db, 'published_modifiers', mod.id), payload);
    }

    batch.set(settingsRef, {
      ...settings,
      lastPublishedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'menu_settings/main');
  }
}

async function markDraftDirty(adminUid: string): Promise<void> {
  const settingsRef = doc(db, 'menu_settings', 'main');
  try {
    await updateDoc(settingsRef, {
      hasUnpublishedChanges: true,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'menu_settings/main');
  }
}

// ============================================================================
// Category CRUD
// ============================================================================

export async function createCategory(
  input: Omit<MenuCategory, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  adminUid: string
): Promise<string> {
  const id = generateSafeId('cat');
  const payload = {
    ...sanitizeCategoryPayload({ ...input, id, ownerUid: adminUid }, adminUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'categories', id), payload);
    await markDraftDirty(adminUid);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `categories/${id}`);
  }
}

export async function updateCategory(
  categoryId: string,
  updates: Partial<Omit<MenuCategory, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  adminUid: string
): Promise<void> {
  const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.nameAr !== undefined) {
    sanitized.nameAr = clampString(updates.nameAr, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'قسم';
  }
  if (updates.nameEn !== undefined) {
    sanitized.nameEn = clampString(updates.nameEn, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'Category';
  }
  if (updates.subtitleAr !== undefined) {
    sanitized.subtitleAr = clampString(updates.subtitleAr, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX);
  }
  if (updates.subtitleEn !== undefined) {
    sanitized.subtitleEn = clampString(updates.subtitleEn, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX);
  }
  if (updates.imageUrl !== undefined) {
    sanitized.imageUrl = updates.imageUrl.slice(0, SCHEMA_LIMITS.IMAGE_URL_MAX);
  }
  if (updates.sortOrder !== undefined) {
    sanitized.sortOrder = Math.max(0, Math.min(10000, Number(updates.sortOrder) || 0));
  }
  if (updates.visible !== undefined) {
    sanitized.visible = Boolean(updates.visible);
  }

  try {
    await updateDoc(doc(db, 'categories', categoryId), sanitized);
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `categories/${categoryId}`);
  }
}

export async function deleteCategory(categoryId: string, adminUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `categories/${categoryId}`);
  }
}

export async function swapCategoryOrder(
  catA: MenuCategory,
  catB: MenuCategory,
  adminUid: string
): Promise<void> {
  const batch = writeBatch(db);
  const orderA = catA.sortOrder;
  const orderB = catB.sortOrder === orderA ? orderA + 1 : catB.sortOrder;
  batch.update(doc(db, 'categories', catA.id), {
    sortOrder: orderB,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'categories', catB.id), {
    sortOrder: orderA,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'categories');
  }
}

// ============================================================================
// Product CRUD
// ============================================================================

export async function createProduct(
  input: Omit<MenuProduct, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  adminUid: string
): Promise<string> {
  const id = generateSafeId('prod');
  const payload = {
    ...sanitizeProductPayload({ ...input, id, ownerUid: adminUid }, adminUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'products', id), payload);
    await markDraftDirty(adminUid);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `products/${id}`);
  }
}

export async function updateProduct(
  productId: string,
  updates: Partial<Omit<MenuProduct, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  adminUid: string
): Promise<void> {
  const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.categoryId !== undefined) sanitized.categoryId = updates.categoryId;
  if (updates.nameAr !== undefined) {
    sanitized.nameAr = clampString(updates.nameAr, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج';
  }
  if (updates.nameEn !== undefined) {
    sanitized.nameEn = clampString(updates.nameEn, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Product';
  }
  if (updates.descriptionAr !== undefined) {
    sanitized.descriptionAr = clampString(updates.descriptionAr, SCHEMA_LIMITS.PRODUCT_DESC_MAX);
  }
  if (updates.descriptionEn !== undefined) {
    sanitized.descriptionEn = clampString(updates.descriptionEn, SCHEMA_LIMITS.PRODUCT_DESC_MAX);
  }
  if (updates.price !== undefined) {
    sanitized.price = clampOptionalNumber(updates.price, 0, SCHEMA_LIMITS.PRICE_MAX);
  }
  if (updates.volumeMl !== undefined) {
    sanitized.volumeMl = clampOptionalNumber(updates.volumeMl, 1, SCHEMA_LIMITS.VOLUME_MAX);
  }
  if (updates.volumeApprox !== undefined) sanitized.volumeApprox = Boolean(updates.volumeApprox);
  if (updates.imageUrl !== undefined) {
    sanitized.imageUrl = updates.imageUrl.slice(0, SCHEMA_LIMITS.IMAGE_URL_MAX);
  }
  if (updates.isPlaceholderImage !== undefined) {
    sanitized.isPlaceholderImage = Boolean(updates.isPlaceholderImage);
  }
  if (updates.available !== undefined) sanitized.available = Boolean(updates.available);
  if (updates.visible !== undefined) sanitized.visible = Boolean(updates.visible);
  if (updates.isApproved !== undefined) sanitized.isApproved = Boolean(updates.isApproved);
  if (updates.needsNameReview !== undefined) {
    sanitized.needsNameReview = Boolean(updates.needsNameReview);
  }
  if (updates.supportsModifiers !== undefined) {
    sanitized.supportsModifiers = Boolean(updates.supportsModifiers);
  }
  if (updates.sortOrder !== undefined) {
    sanitized.sortOrder = Math.max(0, Math.min(10000, Number(updates.sortOrder) || 0));
  }

  try {
    await updateDoc(doc(db, 'products', productId), sanitized);
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
  }
}

export async function deleteProduct(productId: string, adminUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', productId));
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function swapProductOrder(
  prodA: MenuProduct,
  prodB: MenuProduct,
  adminUid: string
): Promise<void> {
  const batch = writeBatch(db);
  const orderA = prodA.sortOrder;
  const orderB = prodB.sortOrder === orderA ? orderA + 1 : prodB.sortOrder;
  batch.update(doc(db, 'products', prodA.id), {
    sortOrder: orderB,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'products', prodB.id), {
    sortOrder: orderA,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'products');
  }
}

// ============================================================================
// Modifier CRUD (Flavors, Toppings & Extras, Options)
// ============================================================================

export async function createModifier(
  input: Omit<MenuModifier, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>,
  adminUid: string
): Promise<string> {
  const id = generateSafeId('mod');
  const payload = {
    ...sanitizeModifierPayload({ ...input, id, ownerUid: adminUid }, adminUid),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'modifiers', id), payload);
    await markDraftDirty(adminUid);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `modifiers/${id}`);
  }
}

export async function updateModifier(
  modifierId: string,
  updates: Partial<Omit<MenuModifier, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>>,
  adminUid: string
): Promise<void> {
  const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.type !== undefined) sanitized.type = updates.type;
  if (updates.nameAr !== undefined) {
    sanitized.nameAr = clampString(updates.nameAr, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'خيار';
  }
  if (updates.nameEn !== undefined) {
    sanitized.nameEn = clampString(updates.nameEn, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'Option';
  }
  if (updates.price !== undefined) {
    sanitized.price = clampOptionalNumber(updates.price, 0, 10000);
  }
  if (updates.productIds !== undefined) {
    sanitized.productIds = updates.productIds
      .filter((id) => SCHEMA_LIMITS.ID_REGEX.test(id))
      .slice(0, SCHEMA_LIMITS.MODIFIER_PRODUCT_IDS_MAX);
  }
  if (updates.active !== undefined) sanitized.active = Boolean(updates.active);
  if (updates.isApproved !== undefined) sanitized.isApproved = Boolean(updates.isApproved);
  if (updates.sortOrder !== undefined) {
    sanitized.sortOrder = Math.max(0, Math.min(10000, Number(updates.sortOrder) || 0));
  }

  try {
    await updateDoc(doc(db, 'modifiers', modifierId), sanitized);
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `modifiers/${modifierId}`);
  }
}

export async function deleteModifier(modifierId: string, adminUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'modifiers', modifierId));
    await markDraftDirty(adminUid);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `modifiers/${modifierId}`);
  }
}

// ============================================================================
// Settings Update, Publish Draft -> Live, & Restore Operations
// ============================================================================

export async function updateDefaultToppingPrice(price: number, adminUid: string): Promise<void> {
  const safePrice = Math.max(0, Math.min(1000, Number(price) || 0));
  try {
    await updateDoc(doc(db, 'menu_settings', 'main'), {
      defaultToppingPrice: safePrice,
      hasUnpublishedChanges: true,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'menu_settings/main');
  }
}

export async function publishDraftToLive(
  draftCategories: MenuCategory[],
  draftProducts: MenuProduct[],
  draftModifiers: MenuModifier[],
  currentSettings: MenuSettings | null,
  adminUid: string
): Promise<void> {
  try {
    const [pubCatsSnap, pubProdsSnap, pubModsSnap] = await Promise.all([
      getDocs(collection(db, 'published_categories')),
      getDocs(collection(db, 'published_products')),
      getDocs(collection(db, 'published_modifiers')),
    ]);

    const existingPubCatIds = new Set(pubCatsSnap.docs.map((d) => d.id));
    const existingPubProdIds = new Set(pubProdsSnap.docs.map((d) => d.id));
    const existingPubModIds = new Set(pubModsSnap.docs.map((d) => d.id));

    const draftCatIds = new Set(draftCategories.map((c) => c.id));
    const draftProdIds = new Set(draftProducts.map((p) => p.id));
    const draftModIds = new Set(draftModifiers.map((m) => m.id));

    const batch = writeBatch(db);

    // 1. Upsert published categories
    for (const cat of draftCategories) {
      const ref = doc(db, 'published_categories', cat.id);
      const clean = sanitizeCategoryPayload(cat, adminUid);
      if (existingPubCatIds.has(cat.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const oldId of existingPubCatIds) {
      if (!draftCatIds.has(oldId)) {
        batch.delete(doc(db, 'published_categories', oldId));
      }
    }

    // 2. Upsert published products
    for (const prod of draftProducts) {
      if (!draftCatIds.has(prod.categoryId)) continue;
      const ref = doc(db, 'published_products', prod.id);
      const clean = sanitizeProductPayload(prod, adminUid);
      if (existingPubProdIds.has(prod.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const oldId of existingPubProdIds) {
      if (!draftProdIds.has(oldId)) {
        batch.delete(doc(db, 'published_products', oldId));
      }
    }

    // 3. Upsert published modifiers
    for (const mod of draftModifiers) {
      const ref = doc(db, 'published_modifiers', mod.id);
      const clean = sanitizeModifierPayload(mod, adminUid);
      if (existingPubModIds.has(mod.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, {
          ...clean,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const oldId of existingPubModIds) {
      if (!draftModIds.has(oldId)) {
        batch.delete(doc(db, 'published_modifiers', oldId));
      }
    }

    // 4. Update publish state in menu_settings/main
    const nextVersion = (currentSettings?.publishedVersion ?? 0) + 1;
    batch.update(doc(db, 'menu_settings', 'main'), {
      publishedVersion: nextVersion,
      hasUnpublishedChanges: false,
      lastPublishedAt: serverTimestamp(),
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'published_products');
  }
}

export async function restoreDraftFromPublished(adminUid: string): Promise<void> {
  try {
    const [
      pubCatsSnap,
      pubProdsSnap,
      pubModsSnap,
      draftCatsSnap,
      draftProdsSnap,
      draftModsSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'published_categories')),
      getDocs(collection(db, 'published_products')),
      getDocs(collection(db, 'published_modifiers')),
      getDocs(collection(db, 'categories')),
      getDocs(collection(db, 'products')),
      getDocs(collection(db, 'modifiers')),
    ]);

    const existingDraftCatIds = new Set(draftCatsSnap.docs.map((d) => d.id));
    const existingDraftProdIds = new Set(draftProdsSnap.docs.map((d) => d.id));
    const existingDraftModIds = new Set(draftModsSnap.docs.map((d) => d.id));

    const pubCatIds = new Set(pubCatsSnap.docs.map((d) => d.id));
    const pubProdIds = new Set(pubProdsSnap.docs.map((d) => d.id));
    const pubModIds = new Set(pubModsSnap.docs.map((d) => d.id));

    const batch = writeBatch(db);

    for (const docSnap of pubCatsSnap.docs) {
      const cat = docSnap.data() as MenuCategory;
      const clean = sanitizeCategoryPayload(cat, adminUid);
      const ref = doc(db, 'categories', cat.id);
      if (existingDraftCatIds.has(cat.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftCatIds) {
      if (!pubCatIds.has(id)) batch.delete(doc(db, 'categories', id));
    }

    for (const docSnap of pubProdsSnap.docs) {
      const prod = docSnap.data() as MenuProduct;
      const clean = sanitizeProductPayload(prod, adminUid);
      const ref = doc(db, 'products', prod.id);
      if (existingDraftProdIds.has(prod.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftProdIds) {
      if (!pubProdIds.has(id)) batch.delete(doc(db, 'products', id));
    }

    for (const docSnap of pubModsSnap.docs) {
      const mod = docSnap.data() as MenuModifier;
      const clean = sanitizeModifierPayload(mod, adminUid);
      const ref = doc(db, 'modifiers', mod.id);
      if (existingDraftModIds.has(mod.id)) {
        const { id: _id, ownerUid: _owner, ...editable } = clean;
        batch.update(ref, { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftModIds) {
      if (!pubModIds.has(id)) batch.delete(doc(db, 'modifiers', id));
    }

    batch.update(doc(db, 'menu_settings', 'main'), {
      hasUnpublishedChanges: false,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

export async function restoreFactoryDefaults(
  currentSettings: MenuSettings | null,
  adminUid: string
): Promise<void> {
  try {
    const [
      draftCatsSnap,
      draftProdsSnap,
      draftModsSnap,
      pubCatsSnap,
      pubProdsSnap,
      pubModsSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'categories')),
      getDocs(collection(db, 'products')),
      getDocs(collection(db, 'modifiers')),
      getDocs(collection(db, 'published_categories')),
      getDocs(collection(db, 'published_products')),
      getDocs(collection(db, 'published_modifiers')),
    ]);

    const defaultCats = buildDefaultCategories(adminUid);
    const defaultProds = buildDefaultProducts(adminUid);
    const defaultMods = buildDefaultModifiers(adminUid);

    const defaultCatIds = new Set(defaultCats.map((c) => c.id));
    const defaultProdIds = new Set(defaultProds.map((p) => p.id));
    const defaultModIds = new Set(defaultMods.map((m) => m.id));

    const existingDraftCatIds = new Set(draftCatsSnap.docs.map((d) => d.id));
    const existingDraftProdIds = new Set(draftProdsSnap.docs.map((d) => d.id));
    const existingDraftModIds = new Set(draftModsSnap.docs.map((d) => d.id));
    const existingPubCatIds = new Set(pubCatsSnap.docs.map((d) => d.id));
    const existingPubProdIds = new Set(pubProdsSnap.docs.map((d) => d.id));
    const existingPubModIds = new Set(pubModsSnap.docs.map((d) => d.id));

    const batch = writeBatch(db);

    for (const cat of defaultCats) {
      const clean = sanitizeCategoryPayload(cat, adminUid);
      const { id: _id, ownerUid: _owner, ...editable } = clean;
      if (existingDraftCatIds.has(cat.id)) {
        batch.update(doc(db, 'categories', cat.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'categories', cat.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      if (existingPubCatIds.has(cat.id)) {
        batch.update(doc(db, 'published_categories', cat.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'published_categories', cat.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftCatIds) {
      if (!defaultCatIds.has(id)) batch.delete(doc(db, 'categories', id));
    }
    for (const id of existingPubCatIds) {
      if (!defaultCatIds.has(id)) batch.delete(doc(db, 'published_categories', id));
    }

    for (const prod of defaultProds) {
      const clean = sanitizeProductPayload(prod, adminUid);
      const { id: _id, ownerUid: _owner, ...editable } = clean;
      if (existingDraftProdIds.has(prod.id)) {
        batch.update(doc(db, 'products', prod.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'products', prod.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      if (existingPubProdIds.has(prod.id)) {
        batch.update(doc(db, 'published_products', prod.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'published_products', prod.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftProdIds) {
      if (!defaultProdIds.has(id)) batch.delete(doc(db, 'products', id));
    }
    for (const id of existingPubProdIds) {
      if (!defaultProdIds.has(id)) batch.delete(doc(db, 'published_products', id));
    }

    for (const mod of defaultMods) {
      const clean = sanitizeModifierPayload(mod, adminUid);
      const { id: _id, ownerUid: _owner, ...editable } = clean;
      if (existingDraftModIds.has(mod.id)) {
        batch.update(doc(db, 'modifiers', mod.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'modifiers', mod.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      if (existingPubModIds.has(mod.id)) {
        batch.update(doc(db, 'published_modifiers', mod.id), { ...editable, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(db, 'published_modifiers', mod.id), { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    }
    for (const id of existingDraftModIds) {
      if (!defaultModIds.has(id)) batch.delete(doc(db, 'modifiers', id));
    }
    for (const id of existingPubModIds) {
      if (!defaultModIds.has(id)) batch.delete(doc(db, 'published_modifiers', id));
    }

    const settingsRef = doc(db, 'menu_settings', 'main');
    if (currentSettings) {
      batch.update(settingsRef, {
        storeNameAr: 'قيشا بايتز',
        storeNameEn: "Geesha's Bite",
        defaultToppingPrice: 3,
        publishedVersion: (currentSettings.publishedVersion ?? 0) + 1,
        hasUnpublishedChanges: false,
        lastPublishedAt: serverTimestamp(),
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(settingsRef, {
        storeNameAr: 'قيشا بايتز',
        storeNameEn: "Geesha's Bite",
        currency: 'SAR',
        defaultToppingPrice: 3,
        publishedVersion: 1,
        hasUnpublishedChanges: false,
        lastPublishedAt: serverTimestamp(),
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'menu_settings/main');
  }
}

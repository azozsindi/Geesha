import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  buildDailySpecialCategory,
  buildDefaultCategories,
  buildDefaultModifiers,
  buildDefaultProducts,
  buildDefaultPromoBoard,
  buildDefaultSettings,
} from '../src/catalog/defaultMenu.ts';
import {
  SCHEMA_LIMITS,
  type AdminUser,
  type CancellationReasonCode,
  type CustomerOrder,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type MenuSettings,
  type OrderAuditEvent,
  type OrderItemSize,
  type OrderLineItem,
  type OrderPaymentMethod,
  type OrderPaymentStatus,
  type OrderRefundRecord,
  type OrderSauceRef,
  type OrderStatus,
  type PromoBoardConfig,
  type PromoCtaTargetType,
  type PromoSlide,
  type PromoTheme,
  type PromoTickerSpeed,
  type RefundReasonCode,
} from '../src/types/menu.ts';
import {
  DEFAULT_KEPT_SIGNATURE_PRICE,
  DEFAULT_LAUNCH_DISCOUNT_PERCENT,
  LAUNCH_CAMPAIGN_LABEL,
  clampDiscountPercent,
  getActiveLaunchDiscountPercent,
  resolveItemPricing,
  roundSar,
} from '../src/lib/pricing.ts';
import {
  isRemoteStoreConfigured,
  remoteStoreGetJson,
  remoteStoreSetJson,
} from './remoteStore.ts';
import {
  dispatchOrderReadyPush,
  getOrCreateVapidKeys,
  sanitizePushSubscription,
  type StoredPushSubscription,
} from './webPush.ts';
import {
  LOYALTY_SIGNATURE_PRODUCT_ID,
  LOYALTY_STAMPS_REQUIRED,
  LoyaltyApiError,
  creditSignatureCupStamps,
  ensureLoyaltyMemberForCashier,
  getLoyaltyMemberByPhone,
  getTawkedConfigStatus,
  listLoyaltyMembersForAdmin,
  normalizeSaudiMobile05,
  redeemOneFreeSignatureCup,
  refundFreeSignatureCup,
  startTawkedOtp,
  updateLoyaltyMemberProfileName,
  verifyTawkedOtpAndLogin,
} from './tawkedLoyalty.ts';

interface StoredAdminAuth {
  username: string;
  salt: string;
  hash: string;
  recoverySalt?: string;
  recoveryHash?: string;
  createdAt: string;
  updatedAt: string;
}

interface MenuStore {
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  publishedCategories: MenuCategory[];
  publishedProducts: MenuProduct[];
  publishedModifiers: MenuModifier[];
  settings: MenuSettings;
  dailySpecialSeeded?: boolean;
  launchPlanMigrated?: boolean;
  legacy15SlidesCleaned?: boolean;
  signatureRebrandMigrated?: boolean;
  cupWordingCleanupMigrated?: boolean;
  socialLinksSeeded?: boolean;
  karakTeaMigrated?: boolean;
  drinksSubtitleKarakMigrated?: boolean;
}

interface AuthedRequest extends Request {
  adminUser?: AdminUser;
}

// Resolve a writable data directory (Vercel serverless filesystem is read-only outside /tmp)
function resolveWritableDataDir(): string {
  if (process.env.VERCEL === '1') {
    return path.resolve(os.tmpdir(), 'geesha-bite-data');
  }
  const preferred = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, { recursive: true, mode: 0o700 });
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    return path.resolve(os.tmpdir(), 'geesha-bite-data');
  }
}

interface StoredOrderRecord extends CustomerOrder {
  trackingToken: string;
  pushSubscriptions?: StoredPushSubscription[];
}

interface OrdersStore {
  nextOrderNumber: number;
  orders: StoredOrderRecord[];
  auditLog?: OrderAuditEvent[];
}

const DATA_DIR = resolveWritableDataDir();
const MENU_STORE_PATH = path.resolve(DATA_DIR, 'menu-store.json');
const ADMIN_AUTH_PATH = path.resolve(DATA_DIR, 'admin-auth.json');
const ORDERS_STORE_PATH = path.resolve(DATA_DIR, 'orders-store.json');

// Fallback CSPRNG signing key used only when neither SESSION_SECRET nor ADMIN_PASSWORD is configured
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const LOYALTY_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 15;
const LOYALTY_OTP_WINDOW_MS = 15 * 60 * 1000;
const LOYALTY_OTP_IP_MAX = 6;
const LOYALTY_VERIFY_IP_MAX = 20;
const ORDER_WINDOW_MS = 10 * 60 * 1000;
const ORDER_MAX_PER_WINDOW = 25;
const MAX_STORED_ORDERS = 500;
const MAX_AUDIT_EVENTS = 1000;

const VALID_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'new',
  'preparing',
  'ready',
  'completed',
  'cancelled',
]);

const VALID_CANCELLATION_REASON_CODES: ReadonlySet<CancellationReasonCode> = new Set([
  'customer_request',
  'item_unavailable',
  'duplicate_order',
  'wrong_order',
  'no_show',
  'other',
]);

const VALID_REFUND_REASON_CODES: ReadonlySet<RefundReasonCode> = new Set([
  'order_cancelled',
  'customer_dissatisfied',
  'item_missing',
  'duplicate_charge',
  'other',
]);

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const orderAttempts = new Map<string, { count: number; resetAt: number }>();
const loyaltyOtpStartAttempts = new Map<string, { count: number; resetAt: number }>();
const loyaltyOtpVerifyAttempts = new Map<string, { count: number; resetAt: number }>();
let claimInFlight = false;

// ============================================================================
// Filesystem Helpers (Fixed Safe Paths strictly inside DATA_DIR)
// ============================================================================

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid data path');
  }
  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, resolved);
}

// ============================================================================
// Admin Credential & Session Helpers (scrypt + timingSafeEqual + HMAC Bearer)
// ============================================================================

function getEnvAdminCredentials(): { username: string; password: string } | null {
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (!password) return null;
  const username = process.env.ADMIN_USERNAME?.trim() || 'ADMINX';
  return { username, password };
}

const ADMIN_AUTH_KV_KEY = 'geesha_bite_admin_auth_v1';
const MENU_KV_KEY = 'geesha_bite_menu_v1';
const ORDERS_KV_KEY = 'geesha_bite_orders_v1';

let cachedAdminAuth: StoredAdminAuth | null = null;
let cachedAdminAuthMtimeMs = 0;

function readStoredAdminAuthFromDisk(): StoredAdminAuth | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_PATH)) return null;
    const stat = fs.statSync(ADMIN_AUTH_PATH);
    if (cachedAdminAuth && stat.mtimeMs === cachedAdminAuthMtimeMs) {
      return cachedAdminAuth;
    }
    const raw = fs.readFileSync(ADMIN_AUTH_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminAuth>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.username.length > 0 &&
      parsed.salt.length > 0 &&
      parsed.hash.length > 0
    ) {
      cachedAdminAuth = parsed as StoredAdminAuth;
      cachedAdminAuthMtimeMs = stat.mtimeMs;
      return cachedAdminAuth;
    }
    return null;
  } catch {
    return null;
  }
}

async function loadStoredAdminAuth(): Promise<StoredAdminAuth | null> {
  if (isRemoteStoreConfigured()) {
    try {
      const remote = await remoteStoreGetJson<Partial<StoredAdminAuth>>(ADMIN_AUTH_KV_KEY);
      if (
        remote &&
        typeof remote.username === 'string' &&
        typeof remote.salt === 'string' &&
        typeof remote.hash === 'string' &&
        remote.username.length > 0 &&
        remote.salt.length > 0 &&
        remote.hash.length > 0
      ) {
        cachedAdminAuth = remote as StoredAdminAuth;
        return cachedAdminAuth;
      }
    } catch {
      // Fall back to local disk if remote store transiently fails
    }
  }
  return readStoredAdminAuthFromDisk();
}

async function persistStoredAdminAuth(record: StoredAdminAuth): Promise<void> {
  cachedAdminAuth = record;
  try {
    writeJsonAtomic(ADMIN_AUTH_PATH, record);
    cachedAdminAuthMtimeMs = fs.statSync(ADMIN_AUTH_PATH).mtimeMs;
  } catch {
    // Ignore read-only local disk errors when remote store is available
  }
  if (isRemoteStoreConfigured()) {
    await remoteStoreSetJson(ADMIN_AUTH_KV_KEY, record);
  }
}

function getSessionSigningKey(storedAuth?: StoredAdminAuth | null): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) {
    return explicit;
  }
  // Derive a consistent server-side HMAC key from configured env credentials so
  // stateless serverless instances (e.g. Vercel) validate tokens issued by sibling instances.
  const envCreds = getEnvAdminCredentials();
  if (envCreds) {
    return crypto
      .createHmac('sha256', 'geesha-bite-session-signing-v1')
      .update(`${envCreds.username}:${envCreds.password}`)
      .digest('hex');
  }
  const stored = storedAuth ?? cachedAdminAuth ?? readStoredAdminAuthFromDisk();
  if (stored) {
    return crypto
      .createHmac('sha256', 'geesha-bite-stored-session-v1')
      .update(`${stored.salt}:${stored.hash}`)
      .digest('hex');
  }
  return EPHEMERAL_FALLBACK_KEY;
}

function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `GB-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function normalizeRecoveryCode(code: string): string {
  return normalizeDigits(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPasswordScrypt(password: string, salt: string, storedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHashHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function signSessionToken(user: AdminUser, storedAuth?: StoredAdminAuth | null): string {
  const payload = {
    uid: user.uid,
    username: user.username,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey(storedAuth))
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token: string, storedAuth?: StoredAdminAuth | null): AdminUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningKey(storedAuth))
    .update(payloadB64)
    .digest('base64url');

  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      username?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { uid: parsed.uid, username: parsed.username };
  } catch {
    return null;
  }
}

const ADMIN_SESSION_COOKIE = 'geesha_admin_session';

function readCookieValue(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  const pairs = raw.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return pair.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  return (
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.VERCEL === '1'
  );
}

function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  const https = isHttpsRequest(req);
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAdminSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${ADMIN_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function passesCookieCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with']) {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
    .toString()
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && host) {
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  return false;
}

async function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let token = '';
    let usedCookie = false;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      token = readCookieValue(req, ADMIN_SESSION_COOKIE)?.trim() || '';
      usedCookie = Boolean(token);
    }
    if (!token) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    if (usedCookie && !passesCookieCsrfCheck(req)) {
      res.status(403).json({ error: 'CSRF_CHECK_FAILED' });
      return;
    }
    const stored = getEnvAdminCredentials() ? null : await loadStoredAdminAuth();
    const user = verifySessionToken(token, stored);
    if (!user) {
      res.status(401).json({ error: 'INVALID_OR_EXPIRED_SESSION' });
      return;
    }
    req.adminUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = loginAttempts.get(ip);
  if (!record || record.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  record.count += 1;
  return record.count <= LOGIN_MAX_ATTEMPTS;
}

const LOYALTY_SESSION_COOKIE = 'geesha_loyalty_session';

function signLoyaltySessionToken(phone05: string, storedAuth?: StoredAdminAuth | null): string {
  const payload = {
    scope: 'loyalty',
    phone: phone05,
    exp: Date.now() + LOYALTY_TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningKey(storedAuth))
    .update(`loyalty:${payloadB64}`)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyLoyaltySessionToken(token: string, storedAuth?: StoredAdminAuth | null): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSigningKey(storedAuth))
    .update(`loyalty:${payloadB64}`)
    .digest('base64url');

  if (!safeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      scope?: unknown;
      phone?: unknown;
      exp?: unknown;
    };
    if (
      parsed.scope !== 'loyalty' ||
      typeof parsed.phone !== 'string' ||
      !/^05\d{8}$/.test(parsed.phone) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed.phone;
  } catch {
    return null;
  }
}

function setLoyaltySessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(LOYALTY_TOKEN_TTL_MS / 1000);
  const https = isHttpsRequest(req);
  const parts = [
    `${LOYALTY_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearLoyaltySessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${LOYALTY_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

async function resolveVerifiedLoyaltyPhone(
  req: Request,
  enforceCsrfForCookie = true
): Promise<string | null> {
  let token = '';
  let usedCookie = false;
  const headerToken = req.headers['x-loyalty-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    token = headerToken.trim();
  } else {
    token = readCookieValue(req, LOYALTY_SESSION_COOKIE)?.trim() || '';
    usedCookie = Boolean(token);
  }
  if (!token) return null;
  if (usedCookie && enforceCsrfForCookie && !passesCookieCsrfCheck(req)) {
    return null;
  }
  const stored = getEnvAdminCredentials() ? null : await loadStoredAdminAuth();
  return verifyLoyaltySessionToken(token, stored);
}

function checkRateLimitMap(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  windowMs: number,
  maxPerWindow: number
): boolean {
  const now = Date.now();
  const record = map.get(key);
  if (!record || record.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  record.count += 1;
  return record.count <= maxPerWindow;
}

function checkOrderRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = orderAttempts.get(ip);
  if (!record || record.resetAt <= now) {
    orderAttempts.set(ip, { count: 1, resetAt: now + ORDER_WINDOW_MS });
    return true;
  }
  record.count += 1;
  return record.count <= ORDER_MAX_PER_WINDOW;
}

// ============================================================================
// Menu Store Persistence & Validation
// ============================================================================

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampOptionalNumber(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.min(max, Math.max(min, num));
}

function sanitizeImageUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().slice(0, SCHEMA_LIMITS.IMAGE_URL_MAX);
  if (!trimmed) return '';
  // Allow only relative paths, http(s) URLs, or base64 data:image/*
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return '';
}

function generateSafeId(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex');
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.slice(0, SCHEMA_LIMITS.ID_MAX);
}

function buildInitialMenuStore(): MenuStore {
  const now = new Date().toISOString();
  const categories = buildDefaultCategories('admin').map((c) => ({
    ...c,
    createdAt: now,
    updatedAt: now,
  }));
  const products = buildDefaultProducts('admin').map((p) => ({
    ...p,
    createdAt: now,
    updatedAt: now,
  }));
  const modifiers = buildDefaultModifiers('admin').map((m) => ({
    ...m,
    createdAt: now,
    updatedAt: now,
  }));
  const settings: MenuSettings = {
    ...buildDefaultSettings('admin'),
    lastPublishedAt: now,
    updatedAt: now,
  };
  return {
    categories,
    products,
    modifiers,
    publishedCategories: structuredClone(categories),
    publishedProducts: structuredClone(products),
    publishedModifiers: structuredClone(modifiers),
    settings,
    dailySpecialSeeded: true,
  };
}

function ensureDailySpecialCategory(store: MenuStore): boolean {
  if (store.dailySpecialSeeded) return false;
  const now = new Date().toISOString();

  const injectInto = (list: MenuCategory[]): void => {
    if (!Array.isArray(list)) return;
    const exists = list.some(
      (c) => c.id === 'cat_daily_special' || c.nameAr.includes('طبخة قيشا')
    );
    if (exists) return;

    const snacksCat = list.find((c) => c.id === 'cat_snacks');
    const toppingsIdx = list.findIndex((c) => c.id === 'cat_toppings');
    const targetOrder = snacksCat ? snacksCat.sortOrder + 1 : 4;

    for (const c of list) {
      if (c.sortOrder >= targetOrder) {
        c.sortOrder += 1;
      }
    }

    const dailyCat: MenuCategory = {
      ...buildDailySpecialCategory('admin'),
      sortOrder: targetOrder,
      createdAt: now,
      updatedAt: now,
    };

    if (toppingsIdx !== -1) {
      list.splice(toppingsIdx, 0, dailyCat);
    } else {
      list.push(dailyCat);
    }
  };

  injectInto(store.categories);
  injectInto(store.publishedCategories);
  store.dailySpecialSeeded = true;
  return true;
}

let cachedStore: MenuStore | null = null;
let cachedMenuMtimeMs = 0;

function readMenuStoreFromDisk(): MenuStore {
  try {
    if (fs.existsSync(MENU_STORE_PATH)) {
      const stat = fs.statSync(MENU_STORE_PATH);
      if (cachedStore && stat.mtimeMs === cachedMenuMtimeMs) {
        return cachedStore;
      }
      const parsed = JSON.parse(fs.readFileSync(MENU_STORE_PATH, 'utf8')) as MenuStore;
      if (Array.isArray(parsed.categories) && Array.isArray(parsed.products) && parsed.settings) {
        cachedStore = parsed;
        cachedMenuMtimeMs = stat.mtimeMs;
        return cachedStore;
      }
    }
  } catch {
    // Fall back to clean default catalog if file is unreadable
  }
  if (!cachedStore) {
    cachedStore = buildInitialMenuStore();
    try {
      writeJsonAtomic(MENU_STORE_PATH, cachedStore);
      cachedMenuMtimeMs = fs.statSync(MENU_STORE_PATH).mtimeMs;
    } catch {
      // Keep in-memory store even if disk persistence is temporarily unavailable
    }
  }
  return cachedStore;
}

function normalizeCatalogText(raw: string): string {
  if (!raw) return raw;
  return raw
    .replace(/موهيتو\s+انريجي/g, 'موهيتو إنرجي')
    .replace(/انريجي/g, 'إنرجي')
    .replace(/شوكولاته/g, 'شوكولاتة')
    .replace(/كاتشاب/g, 'كاتشب');
}

function normalizeAllCapsEnglish(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return raw;
  if (/^[A-Z0-9\s&'’\-/]+$/.test(trimmed) && /[A-Z]{2,}/.test(trimmed)) {
    return trimmed
      .toLowerCase()
      .replace(/(^|[\s\-/])([a-z])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
  }
  return raw;
}

const LEGACY_PRODUCT_BASE64_HASHES = new Set<string>([
  'd0501e0734b728b2', // prod_signature
  '13ad01d7312e740f', // prod_drink_hibiscus
  'ab78f08a9e5b76cd', // prod_drink_ice_tea
  '691da4a23d040f04', // prod_drink_mojito
  'e86d953bf45e3192', // prod_snack_fries
  'fd5c472535af5c00', // prod_snack_lahoh
  'b18861a96344d5c6', // prod_snack_pancake
  'e9f7b005b1429b73', // prod_special_cheesecake
  '6e42986d13da1ce1', // prod_my694ldr_b3ef8c34 (Karak Tea)
]);

const EXTERNAL_PRODUCT_WEBP_MAP: Record<string, string> = {
  prod_signature: '/assets/menu/prod_signature.webp',
  prod_drink_hibiscus: '/assets/menu/prod_drink_hibiscus.webp',
  prod_drink_ice_tea: '/assets/menu/prod_drink_ice_tea.webp',
  prod_drink_mojito: '/assets/menu/prod_drink_mojito.webp',
  prod_drink_karak: '/assets/menu/geesha-bite-karak-tea.webp',
  prod_my694ldr_b3ef8c34: '/assets/menu/geesha-bite-karak-tea.webp',
  prod_snack_fries: '/assets/menu/prod_snack_fries.webp',
  prod_snack_lahoh: '/assets/menu/prod_snack_lahoh.webp',
  prod_snack_pancake: '/assets/menu/prod_snack_pancake.webp',
  prod_special_cheesecake: '/assets/menu/prod_special_cheesecake.webp',
};

const EXTERNAL_CATEGORY_WEBP_MAP: Record<string, string> = {
  cat_signature: '/assets/menu/prod_signature.webp',
  cat_drinks: '/assets/menu/prod_drink_hibiscus.webp',
  cat_snacks: '/assets/menu/prod_snack_lahoh.webp',
};

const EXTERNAL_SAUCE_WEBP_MAP: Record<string, string> = {
  mod_sauce_chocolate: '/assets/menu/sauces/mod_sauce_chocolate.webp',
  mod_sauce_strawberry: '/assets/menu/sauces/mod_sauce_strawberry.webp',
  mod_sauce_cheese: '/assets/menu/sauces/mod_sauce_cheese.webp',
  mod_sauce_garlic: '/assets/menu/sauces/mod_sauce_garlic.webp',
  mod_sauce_shatta: '/assets/menu/sauces/mod_sauce_shatta.webp',
  mod_sauce_ketchup: '/assets/menu/sauces/mod_sauce_ketchup.webp',
  mod_sauce_hilbah: '/assets/menu/sauces/mod_sauce_hilbah.webp',
  mod_sauce_humar: '/assets/menu/sauces/mod_sauce_humar.webp',
  mod_sauce_spicy_chili: '/assets/menu/sauces/mod_sauce_spicy_chili.webp',
  mod_sauce_green_cilantro: '/assets/menu/sauces/mod_sauce_green_cilantro.webp',
};

function shouldMigrateProductImageToWebp(prodId: string, imageUrl: string): boolean {
  const target = EXTERNAL_PRODUCT_WEBP_MAP[prodId];
  if (!target) return false;
  const trimmed = (imageUrl || '').trim();
  if (!trimmed || trimmed === target) return false;
  if (
    trimmed.startsWith('/src/assets/images/') ||
    trimmed === '/assets/geesha_signature_cup.png' ||
    trimmed === '/assets/geesha_signature_official_1.jpg' ||
    trimmed.startsWith('/assets/aistudio/WhatsApp_Image_2026-12-22')
  ) {
    return true;
  }
  if (trimmed.startsWith('data:image/')) {
    const hash = crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 16);
    if (LEGACY_PRODUCT_BASE64_HASHES.has(hash)) {
      return true;
    }
  }
  return false;
}

function normalizeCatalogStore(store: MenuStore): boolean {
  let changed = false;

  const cleanCategories = (list: MenuCategory[]) => {
    if (!Array.isArray(list)) return;
    for (const cat of list) {
      const nextAr = normalizeCatalogText(cat.nameAr);
      if (nextAr !== cat.nameAr) {
        cat.nameAr = nextAr;
        changed = true;
      }
      const nextEn = normalizeAllCapsEnglish(cat.nameEn).replace(/Geesha’s/g, "Geesha's");
      if (nextEn !== cat.nameEn) {
        cat.nameEn = nextEn;
        changed = true;
      }
      const nextSubAr = normalizeCatalogText(cat.subtitleAr);
      if (nextSubAr !== cat.subtitleAr) {
        cat.subtitleAr = nextSubAr;
        changed = true;
      }
      const catTarget = EXTERNAL_CATEGORY_WEBP_MAP[cat.id];
      if (
        catTarget &&
        cat.imageUrl &&
        (cat.imageUrl.startsWith('/src/assets/images/') ||
          cat.imageUrl === '/assets/geesha_signature_cup.png')
      ) {
        cat.imageUrl = catTarget;
        changed = true;
      }
    }
  };

  const cleanProducts = (list: MenuProduct[]) => {
    if (!Array.isArray(list)) return;
    for (const prod of list) {
      const nextAr = normalizeCatalogText(prod.nameAr);
      if (nextAr !== prod.nameAr) {
        prod.nameAr = nextAr;
        changed = true;
      }
      const nextDescAr = normalizeCatalogText(prod.descriptionAr);
      if (nextDescAr !== prod.descriptionAr) {
        prod.descriptionAr = nextDescAr;
        changed = true;
      }
      if (shouldMigrateProductImageToWebp(prod.id, prod.imageUrl)) {
        prod.imageUrl = EXTERNAL_PRODUCT_WEBP_MAP[prod.id];
        prod.isPlaceholderImage = false;
        changed = true;
      }
    }
  };

  const cleanModifiers = (list: MenuModifier[]) => {
    if (!Array.isArray(list)) return;
    for (const mod of list) {
      let nextAr = normalizeCatalogText(mod.nameAr);
      let nextEn = mod.nameEn;
      if (mod.type === 'topping') {
        nextAr = nextAr
          .replace(/^\s*\d+\s*[\-–—.)]?\s+/, '')
          .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
          .trim();
        nextEn = nextEn
          .replace(/^\s*\d+\s*[\-–—.)]?\s+/, '')
          .replace(/\s*\(\s*~?\d+\s*(?:مل|ml)\s*\)/gi, '')
          .trim();
        const sauceImg = EXTERNAL_SAUCE_WEBP_MAP[mod.id];
        if (sauceImg && !mod.imageUrl?.trim()) {
          mod.imageUrl = sauceImg;
          changed = true;
        }
      }
      if (nextAr !== mod.nameAr) {
        mod.nameAr = nextAr;
        changed = true;
      }
      if (nextEn !== mod.nameEn) {
        mod.nameEn = nextEn;
        changed = true;
      }
    }
  };

  const cleanSettings = (settingsObj?: MenuSettings) => {
    if (!settingsObj) return;
    if (settingsObj.storeNameEn && settingsObj.storeNameEn.includes('Geesha’s')) {
      settingsObj.storeNameEn = settingsObj.storeNameEn.replace(/Geesha’s/g, "Geesha's");
      changed = true;
    }
    if (settingsObj.contactPhone === undefined) {
      settingsObj.contactPhone = '+966 56 510 1335';
      changed = true;
    }
    if (settingsObj.whatsappNumber === undefined) {
      settingsObj.whatsappNumber = '+966 56 510 1335';
      changed = true;
    }
    if (settingsObj.mapsUrl === undefined) {
      settingsObj.mapsUrl = 'https://maps.app.goo.gl/4Utf2GVmrouBYrdw8?g_st=ac';
      changed = true;
    }
    if (settingsObj.workingHoursAr) {
      const cleanedAr = settingsObj.workingHoursAr
        .replace(/\s*\(?(?:هذه\s+)?أوقات مؤقتة قابلة للتعديل من (?:لوحة )?الإدارة\.?\)?/g, '')
        .trim();
      if (cleanedAr !== settingsObj.workingHoursAr) {
        settingsObj.workingHoursAr = cleanedAr;
        changed = true;
      }
    }
    if (settingsObj.workingHoursEn) {
      const cleanedEn = settingsObj.workingHoursEn
        .replace(/\s*\(?(?:temporary|placeholder)[^)]*Admin[^)]*\)?\.?/gi, '')
        .trim();
      if (cleanedEn !== settingsObj.workingHoursEn) {
        settingsObj.workingHoursEn = cleanedEn;
        changed = true;
      }
    }
    const slides = settingsObj.promoBoard?.slides;
    if (Array.isArray(slides)) {
      for (const slide of slides) {
        if (slide.imageUrl === '/assets/geesha_signature_cup.png') {
          slide.imageUrl = '/assets/menu/prod_signature.webp';
          changed = true;
        }
      }
    }
  };

  cleanCategories(store.categories);
  cleanCategories(store.publishedCategories);
  cleanProducts(store.products);
  cleanProducts(store.publishedProducts);
  cleanModifiers(store.modifiers);
  cleanModifiers(store.publishedModifiers);
  cleanSettings(store.settings);

  // One-time Grand Opening Launch Plan migration:
  // - Signature Cup base price 24 -> 30 SAR (with 20% launch discount => 24 SAR)
  // - Enable real 20% launch discount across entire menu, hide showcase board, keep ticker ON, prepare "ثبّتناه" OFF
  if (!store.launchPlanMigrated) {
    const upgradeSigPrice = (list: MenuProduct[]) => {
      for (const p of list) {
        if (p.id === LOYALTY_SIGNATURE_PRODUCT_ID && p.price === 24) {
          p.price = 30;
        }
      }
    };
    upgradeSigPrice(store.products);
    upgradeSigPrice(store.publishedProducts);

    const basePromo = store.settings.promoBoard ?? buildDefaultPromoBoard();
    store.settings = {
      ...store.settings,
      publishedVersion: (store.settings.publishedVersion || 1) + 1,
      promoBoard: {
        ...basePromo,
        enabled: true,
        showShowcaseBoard: false,
        tickerEnabled: true,
        tickerTextAr:
          'عرض الافتتاح | OPENING SPECIAL — خصم 20% على كامل المنيو · قيشا سيجنتشر 24 ر.س بدلاً من 30 ر.س · ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا',
        tickerTextEn:
          "عرض الافتتاح | OPENING SPECIAL — 20% OFF the entire menu · GEESHA'S SIGNATURE 24 SAR (was 30 SAR) · GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE",
        launchDiscountEnabled: true,
        launchDiscountPercent: DEFAULT_LAUNCH_DISCOUNT_PERCENT,
        keptPriceModeEnabled: false,
        keptSignaturePrice: DEFAULT_KEPT_SIGNATURE_PRICE,
      },
    };
    store.launchPlanMigrated = true;
    changed = true;
  } else if (store.settings.promoBoard) {
    const pb = store.settings.promoBoard;
    if (pb.launchDiscountPercent === undefined) {
      pb.launchDiscountPercent = DEFAULT_LAUNCH_DISCOUNT_PERCENT;
      changed = true;
    }
    if (pb.keptSignaturePrice === undefined) {
      pb.keptSignaturePrice = DEFAULT_KEPT_SIGNATURE_PRICE;
      changed = true;
    }
    if (pb.keptPriceModeEnabled === undefined) {
      pb.keptPriceModeEnabled = false;
      changed = true;
    }
    if (pb.launchDiscountEnabled === undefined) {
      pb.launchDiscountEnabled = false;
      changed = true;
    }
  }

  // One-time cleanup: replace any legacy 15% draft opening slide with the live 20% Opening Special slide
  // and keep promoBoard.enabled synced with tickerEnabled so Admin never displays contradictory switches.
  if (!store.legacy15SlidesCleaned && store.settings.promoBoard) {
    const pb = store.settings.promoBoard;
    if (Array.isArray(pb.slides)) {
      for (const slide of pb.slides) {
        const hasLegacy15 =
          slide.id === 'promo_grand_opening' &&
          (slide.titleAr?.includes('15%') ||
            slide.subtitleAr?.includes('15%') ||
            slide.highlightAr?.includes('15%') ||
            slide.titleEn?.includes('15%'));
        if (hasLegacy15) {
          slide.eyebrowAr = 'عرض الافتتاح | OPENING SPECIAL';
          slide.eyebrowEn = 'عرض الافتتاح | OPENING SPECIAL';
          slide.titleAr = 'خصم 20% بمناسبة الافتتاح على كامل المنيو';
          slide.titleEn = '20% Off the Entire Menu for Our Grand Opening';
          slide.subtitleAr =
            'قيشا سيجنتشر الآن 24 ر.س بدلاً من 30 ر.س مع خصم 20% على جميع المشروبات ولقمتنا والصلصات عند الطلب والاستلام من الشباك.';
          slide.subtitleEn =
            "GEESHA'S SIGNATURE is now 24 SAR (was 30 SAR), plus 20% off all drinks, bites, and sauces for window pickup.";
          slide.highlightAr = 'خصم 20%';
          slide.highlightEn = '20% OFF';
          slide.validUntilAr = 'عرض الافتتاح · استلام مباشر من الشباك';
          slide.validUntilEn = 'Opening Special · Direct window pickup';
        }
      }
    }
    const tickerOn = pb.tickerEnabled !== false;
    pb.tickerEnabled = tickerOn;
    pb.enabled = tickerOn;
    store.legacy15SlidesCleaned = true;
    changed = true;
  }

  // One-time site-wide rebrand + working hours migration:
  // - cat_signature & prod_signature -> قيشا سيجنتشر / GEESHA'S SIGNATURE
  // - Promo ticker & slides -> عرض الافتتاح | OPENING SPECIAL + قيشا سيجنتشر / GEESHA'S SIGNATURE
  // - Working hours -> يوميًا 4:30 عصرًا – 6:30 صباحًا / Daily 4:30 PM – 6:30 AM (when empty or legacy 4:00–12:00)
  if (!store.signatureRebrandMigrated) {
    const rebrandCatList = (list: MenuCategory[]) => {
      for (const cat of list) {
        if (cat.id === 'cat_signature') {
          cat.nameAr = 'قيشا سيجنتشر';
          cat.nameEn = "GEESHA'S SIGNATURE";
          if (!cat.subtitleAr || cat.subtitleAr.includes('24 ريال') || cat.subtitleAr.includes('كوب قيشا')) {
            cat.subtitleAr = 'كوب 700 مل + صحن من اختيارك';
          }
          if (!cat.subtitleEn || cat.subtitleEn.includes('24 SAR') || /signature cup|geesha cup/i.test(cat.subtitleEn)) {
            cat.subtitleEn = '700 ml Cup + Bowl of your choice';
          }
        }
      }
    };
    const rebrandProdList = (list: MenuProduct[]) => {
      for (const p of list) {
        if (p.id === LOYALTY_SIGNATURE_PRODUCT_ID) {
          p.nameAr = 'قيشا سيجنتشر';
          p.nameEn = "GEESHA'S SIGNATURE";
        }
      }
    };
    rebrandCatList(store.categories);
    rebrandCatList(store.publishedCategories);
    rebrandProdList(store.products);
    rebrandProdList(store.publishedProducts);

    const replaceLegacyCopy = (text: string | undefined): string => {
      if (!text) return '';
      return text
        .replace(/سعر إطلاق خاص/g, 'عرض الافتتاح | OPENING SPECIAL')
        .replace(/سعر خاص للافتتاح/g, 'عرض الافتتاح | OPENING SPECIAL')
        .replace(/Special Launch Price/gi, 'عرض الافتتاح | OPENING SPECIAL')
        .replace(/كوب قيشا السيقنتشر/g, 'قيشا سيجنتشر')
        .replace(/أكواب قيشا/g, 'قيشا سيجنتشر')
        .replace(/كوب قيشا/g, 'قيشا سيجنتشر')
        .replace(/Geesha(?:'|’)?s\s+Cup/gi, "GEESHA'S SIGNATURE")
        .replace(/\bGeesha\s+Cup\b/gi, "GEESHA'S SIGNATURE")
        .replace(/\bSignature\s+Cups?\b/gi, "GEESHA'S SIGNATURE");
    };

    const pb = store.settings.promoBoard;
    if (pb) {
      pb.tickerTextAr = replaceLegacyCopy(pb.tickerTextAr) ||
        'عرض الافتتاح | OPENING SPECIAL — خصم 20% على كامل المنيو · قيشا سيجنتشر 24 ر.س بدلاً من 30 ر.س · ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا';
      pb.tickerTextEn = replaceLegacyCopy(pb.tickerTextEn) ||
        "عرض الافتتاح | OPENING SPECIAL — 20% OFF the entire menu · GEESHA'S SIGNATURE 24 SAR (was 30 SAR) · GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE";
      if (Array.isArray(pb.slides)) {
        for (const slide of pb.slides) {
          slide.eyebrowAr = replaceLegacyCopy(slide.eyebrowAr);
          slide.eyebrowEn = replaceLegacyCopy(slide.eyebrowEn);
          slide.titleAr = replaceLegacyCopy(slide.titleAr);
          slide.titleEn = replaceLegacyCopy(slide.titleEn);
          slide.subtitleAr = replaceLegacyCopy(slide.subtitleAr);
          slide.subtitleEn = replaceLegacyCopy(slide.subtitleEn);
          slide.validUntilAr = replaceLegacyCopy(slide.validUntilAr);
          slide.validUntilEn = replaceLegacyCopy(slide.validUntilEn);
          slide.ctaLabelAr = replaceLegacyCopy(slide.ctaLabelAr);
          slide.ctaLabelEn = replaceLegacyCopy(slide.ctaLabelEn);
        }
      }
    }

    const oldArHours = (store.settings.workingHoursAr || '').trim();
    if (!oldArHours || /4:00|12:00|منتصف الليل/.test(oldArHours)) {
      store.settings.workingHoursAr = 'يوميًا 4:30 عصرًا – 6:30 صباحًا';
    }
    const oldEnHours = (store.settings.workingHoursEn || '').trim();
    if (!oldEnHours || /4:00|12:00/i.test(oldEnHours)) {
      store.settings.workingHoursEn = 'Daily 4:30 PM – 6:30 AM';
    }

    store.settings.publishedVersion = (store.settings.publishedVersion || 1) + 1;
    store.signatureRebrandMigrated = true;
    changed = true;
  }

  // One-time descriptive كوب / Cup wording cleanup across live categories, Signature description, and ticker
  if (!store.cupWordingCleanupMigrated) {
    const cleanCats = (list: MenuCategory[]) => {
      for (const cat of list) {
        if (cat.id === 'cat_signature') {
          cat.subtitleAr = '700 مل + صحن من اختيارك';
          cat.subtitleEn = '700 ml + Bowl of your choice';
        } else if (cat.id === 'cat_toppings') {
          if (cat.subtitleEn && /sauce\s+cups|per\s+cup/i.test(cat.subtitleEn)) {
            cat.subtitleEn = 'Sauces (60 ml) — 3 SAR each';
          }
        }
      }
    };
    const cleanProds = (list: MenuProduct[]) => {
      for (const p of list) {
        if (p.id === LOYALTY_SIGNATURE_PRODUCT_ID) {
          p.descriptionAr =
            '700 مل + صحن من اختيارك. المشروب: كركدية / موهيتو إنرجي / آيس تي (خوخ أو باشن فروت) — الصحن: بان كيك / لحوح / بطاطس.';
          p.descriptionEn =
            '700 ml + Bowl. Drink: Hibiscus / Energy Mojito / Iced Tea (Peach or Passion Fruit) — Bowl: Pancake / Lahoh / Fries.';
        }
      }
    };
    cleanCats(store.categories);
    cleanCats(store.publishedCategories);
    cleanProds(store.products);
    cleanProds(store.publishedProducts);

    const pb = store.settings.promoBoard;
    if (pb) {
      if (pb.tickerTextAr) {
        pb.tickerTextAr = pb.tickerTextAr
          .replace(
            /اشترِ\s*5\s*أكواب\s*والسادس\s*مجان(?:اً|ًا|ا|ً)+/g,
            'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا'
          )
          .replace(/مجانًاً+/g, 'مجانًا')
          .replace(/5\s*أكواب/g, '5');
      }
      if (pb.tickerTextEn) {
        pb.tickerTextEn = pb.tickerTextEn
          .replace(/Buy\s+5\s+Cups,\s*Get\s+the\s+6th\s+FREE/gi, "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE")
          .replace(/\b5\s+Cups\b/gi, '5');
      }
    }

    store.settings.publishedVersion = (store.settings.publishedVersion || 1) + 1;
    store.cupWordingCleanupMigrated = true;
    changed = true;
  }

  if (store.settings.promoBoard?.tickerTextAr?.includes('مجانًاً')) {
    store.settings.promoBoard.tickerTextAr = store.settings.promoBoard.tickerTextAr.replace(
      /مجانًاً+/g,
      'مجانًا'
    );
    changed = true;
  }

  // One-time official social handles seed (Instagram @geesha_bite & TikTok @geesha.bite)
  if (!store.socialLinksSeeded) {
    if (!store.settings.instagramHandle?.trim()) {
      store.settings.instagramHandle = 'geesha_bite';
    }
    if (!store.settings.tiktokHandle?.trim()) {
      store.settings.tiktokHandle = 'geesha.bite';
    }
    store.settings.publishedVersion = (store.settings.publishedVersion || 1) + 1;
    store.socialLinksSeeded = true;
    changed = true;
  }

  if (store.settings.autoPrintThermalReceipt === undefined) {
    store.settings.autoPrintThermalReceipt = true;
    changed = true;
  }

  // One-time Karak Tea SEO & catalog polish migration:
  // - Move Karak Tea from Daily Special to Beverages (cat_drinks)
  // - Set bilingual marketing description (preserving existing price 5 SAR -> 4 SAR with 20% Opening Special)
  // - Replace embedded base64 data URI with standalone descriptive WebP asset
  if (!store.karakTeaMigrated) {
    const isKarak = (p: MenuProduct): boolean => {
      if (p.id === 'prod_my694ldr_b3ef8c34' || p.id === 'prod_drink_karak') return true;
      const combined = `${p.nameAr || ''} ${p.nameEn || ''}`.trim();
      if (!combined || /كركد|hibiscus/i.test(combined)) return false;
      return /(?:شاي|شاهي)\s*كرك|\bkarak\b|(?:^|\s)كرك(?:$|\s)/i.test(combined);
    };
    const migrateKarakList = (list: MenuProduct[]) => {
      for (const p of list) {
        if (!isKarak(p)) continue;
        p.categoryId = 'cat_drinks';
        p.descriptionAr =
          'شاي كرك عدني بالحليب وببهارات خاصة، يُحضّر طازجاً ويُقدّم ساخناً — 300 مل';
        p.descriptionEn =
          'Adeni karak tea with milk and special spices, freshly brewed and served hot — 300 ml';
        if (!p.volumeMl) {
          p.volumeMl = 300;
        }
        if (
          !p.imageUrl ||
          p.imageUrl.startsWith('data:image/') ||
          p.isPlaceholderImage
        ) {
          p.imageUrl = '/assets/menu/geesha-bite-karak-tea.webp';
          p.isPlaceholderImage = false;
        }
        if (p.sortOrder <= 3) {
          p.sortOrder = 4;
        }
        p.updatedAt = new Date().toISOString();
      }
    };
    migrateKarakList(store.products);
    migrateKarakList(store.publishedProducts);
    store.settings.publishedVersion = (store.settings.publishedVersion || 1) + 1;
    store.karakTeaMigrated = true;
    changed = true;
  }

  // One-time Beverages category subtitle update to include Adeni Karak Tea (300 ml)
  if (!store.drinksSubtitleKarakMigrated) {
    const updateDrinksCat = (list: MenuCategory[]) => {
      for (const cat of list) {
        if (cat.id !== 'cat_drinks') continue;
        if (!cat.subtitleAr || !cat.subtitleAr.includes('كرك عدني')) {
          cat.subtitleAr = 'كركدية · آيس تي · موهيتو إنرجي 500 مل — شاي كرك عدني 300 مل';
        }
        if (!cat.subtitleEn || !/karak/i.test(cat.subtitleEn)) {
          cat.subtitleEn = 'Hibiscus · Iced Tea · Energy Mojito 500 ml — Adeni Karak Tea 300 ml';
        }
        cat.updatedAt = new Date().toISOString();
      }
    };
    updateDrinksCat(store.categories);
    updateDrinksCat(store.publishedCategories);
    store.settings.publishedVersion = (store.settings.publishedVersion || 1) + 1;
    store.drinksSubtitleKarakMigrated = true;
    changed = true;
  }

  return changed;
}

async function loadMenuStore(): Promise<MenuStore> {
  let store: MenuStore | null = null;
  if (isRemoteStoreConfigured()) {
    let remoteFailed = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const remote = await remoteStoreGetJson<MenuStore>(MENU_KV_KEY);
        if (remote && Array.isArray(remote.categories) && Array.isArray(remote.products) && remote.settings) {
          cachedStore = remote;
          store = remote;
          remoteFailed = false;
          break;
        }
        // Redis responded cleanly with null/empty (brand-new store)
        remoteFailed = false;
        break;
      } catch {
        remoteFailed = true;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 180));
        }
      }
    }

    if (!store && remoteFailed) {
      // On Vercel serverless, NEVER fall back to an ephemeral /tmp file that may hold stale menu data
      if (process.env.VERCEL === '1') {
        if (cachedStore) {
          store = cachedStore;
        } else {
          throw new Error('MENU_STORE_TEMPORARILY_UNAVAILABLE');
        }
      }
    }
  }
  if (!store) {
    store = readMenuStoreFromDisk();
  }
  if (!store.settings.promoBoard) {
    store.settings = {
      ...store.settings,
      promoBoard: buildDefaultPromoBoard(),
    };
  }
  const seededDaily = ensureDailySpecialCategory(store);
  const normalizedData = normalizeCatalogStore(store);
  if (seededDaily || normalizedData) {
    try {
      await persistMenuStore(store);
    } catch {
      // Non-fatal if persistence transiently fails
    }
  }
  return store;
}

async function persistMenuStore(store: MenuStore): Promise<void> {
  cachedStore = store;
  try {
    writeJsonAtomic(MENU_STORE_PATH, store);
    cachedMenuMtimeMs = fs.statSync(MENU_STORE_PATH).mtimeMs;
  } catch {
    // Keep in-memory store updated even if disk is read-only
  }
  if (isRemoteStoreConfigured()) {
    await remoteStoreSetJson(MENU_KV_KEY, store);
  }
}

let cachedOrdersStore: OrdersStore | null = null;
let cachedOrdersMtimeMs = 0;

function readOrdersFromDisk(): OrdersStore {
  try {
    if (fs.existsSync(ORDERS_STORE_PATH)) {
      const stat = fs.statSync(ORDERS_STORE_PATH);
      if (cachedOrdersStore && stat.mtimeMs === cachedOrdersMtimeMs) {
        return cachedOrdersStore;
      }
      const parsed = JSON.parse(fs.readFileSync(ORDERS_STORE_PATH, 'utf8')) as Partial<OrdersStore>;
      if (Array.isArray(parsed.orders) && typeof parsed.nextOrderNumber === 'number') {
        cachedOrdersStore = {
          nextOrderNumber: Math.max(101, Math.floor(parsed.nextOrderNumber)),
          orders: parsed.orders,
          auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
        };
        cachedOrdersMtimeMs = stat.mtimeMs;
        return cachedOrdersStore;
      }
    }
  } catch {
    // Fall back to cached/empty store if unreadable
  }
  if (!cachedOrdersStore) {
    cachedOrdersStore = { nextOrderNumber: 101, orders: [], auditLog: [] };
  }
  return cachedOrdersStore;
}

async function loadOrdersStore(): Promise<OrdersStore> {
  if (isRemoteStoreConfigured()) {
    try {
      const remote = await remoteStoreGetJson<Partial<OrdersStore>>(ORDERS_KV_KEY);
      if (remote && Array.isArray(remote.orders) && typeof remote.nextOrderNumber === 'number') {
        const normalized: OrdersStore = {
          nextOrderNumber: Math.max(101, Math.floor(remote.nextOrderNumber)),
          orders: remote.orders,
          auditLog: Array.isArray(remote.auditLog) ? remote.auditLog : [],
        };
        cachedOrdersStore = normalized;
        return normalized;
      }
      // Remote store is reachable but empty (first run before any orders)
      const empty: OrdersStore = { nextOrderNumber: 101, orders: [], auditLog: [] };
      cachedOrdersStore = empty;
      return empty;
    } catch (err) {
      console.error('Remote store read failed:', err instanceof Error ? err.message : 'Unknown error');
      if (process.env.VERCEL === '1') {
        throw err;
      }
    }
  }
  return readOrdersFromDisk();
}

async function persistOrdersStore(store: OrdersStore): Promise<void> {
  if (store.orders.length > MAX_STORED_ORDERS) {
    store.orders = store.orders.slice(0, MAX_STORED_ORDERS);
  }
  if (Array.isArray(store.auditLog) && store.auditLog.length > MAX_AUDIT_EVENTS) {
    store.auditLog = store.auditLog.slice(0, MAX_AUDIT_EVENTS);
  }
  cachedOrdersStore = store;
  try {
    writeJsonAtomic(ORDERS_STORE_PATH, store);
    cachedOrdersMtimeMs = fs.statSync(ORDERS_STORE_PATH).mtimeMs;
  } catch {
    // Keep in-memory store updated even if disk is read-only
  }
  if (isRemoteStoreConfigured()) {
    await remoteStoreSetJson(ORDERS_KV_KEY, store);
  }
}

function buildMergedAuditLog(store: OrdersStore): OrderAuditEvent[] {
  const existing = Array.isArray(store.auditLog) ? [...store.auditLog] : [];
  const existingCancelOrderIds = new Set<string>();
  const existingEventIds = new Set<string>();

  for (const ev of existing) {
    existingEventIds.add(ev.id);
    if (ev.type === 'cancellation') {
      existingCancelOrderIds.add(ev.orderId);
    }
  }

  // Include any legacy cancelled orders or refunds not yet present in auditLog
  for (const order of store.orders) {
    if (order.status === 'cancelled' && !existingCancelOrderIds.has(order.id)) {
      const info = order.cancellation;
      existing.push({
        id: `aud_cancel_${order.id}`,
        type: 'cancellation',
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        orderTotal: order.totalAmount,
        reasonCode: info?.reasonCode || 'other',
        reasonText: info?.reasonText || 'إلغاء سابق بدون سبب مسجّل',
        performedAt: info?.cancelledAt || order.updatedAt || order.createdAt,
        performedBy: info?.cancelledBy || 'ADMIN',
      });
      existingCancelOrderIds.add(order.id);
    }
    if (Array.isArray(order.refunds)) {
      for (const refund of order.refunds) {
        const syntheticId = `aud_ref_${refund.id}`;
        if (!existingEventIds.has(syntheticId) && !existingEventIds.has(refund.id)) {
          existing.push({
            id: syntheticId,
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
          existingEventIds.add(syntheticId);
        }
      }
    }
  }

  return existing.sort((a, b) => Date.parse(b.performedAt) - Date.parse(a.performedAt));
}

function toPublicOrder(record: StoredOrderRecord): CustomerOrder {
  const { trackingToken: _hidden, pushSubscriptions, ...order } = record;
  const refundedSum = Array.isArray(order.refunds)
    ? roundSar(order.refunds.reduce((sum, r) => sum + (Number(r.amount) || 0), 0))
    : roundSar(Number(order.refundedAmount) || 0);
  return {
    ...order,
    ...(refundedSum > 0 ? { refundedAmount: refundedSum } : {}),
    hasPushSubscription: Array.isArray(pushSubscriptions) && pushSubscriptions.length > 0,
  };
}

// ============================================================================
// Express API Factory (shared by Node server.ts and Vercel /api/index.ts)
// ============================================================================

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // 0. SEO Crawl Endpoints (always return real text/plain & application/xml instead of 404/SPA HTML)
  app.get('/robots.txt', (_req: Request, res: Response) => {
    res
      .status(200)
      .type('text/plain; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(
        [
          'User-agent: *',
          'Allow: /',
          'Disallow: /admin',
          'Disallow: /cashier',
          'Disallow: /api/',
          '',
          'Sitemap: https://www.geeshabite.com/sitemap.xml',
          '',
        ].join('\n')
      );
  });

  app.get('/sitemap.xml', (_req: Request, res: Response) => {
    const lastmod = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
    res
      .status(200)
      .type('application/xml; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=3600')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          `  <url>\n` +
          `    <loc>https://www.geeshabite.com/</loc>\n` +
          `    <lastmod>${lastmod}</lastmod>\n` +
          `    <changefreq>daily</changefreq>\n` +
          `    <priority>1.0</priority>\n` +
          `  </url>\n` +
          `  <url>\n` +
          `    <loc>https://www.geeshabite.com/qr</loc>\n` +
          `    <lastmod>${lastmod}</lastmod>\n` +
          `    <changefreq>daily</changefreq>\n` +
          `    <priority>0.8</priority>\n` +
          `  </url>\n` +
          `</urlset>\n`
      );
  });

  // 1. Public Published Menu
  app.get('/api/menu/published', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const categories = store.publishedCategories
        .filter((c) => c.visible)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const products = store.publishedProducts
        .filter((p) => p.visible && p.isApproved)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const modifiers = store.publishedModifiers
        .filter((m) => m.active && m.isApproved)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      res.json({
        categories,
        products,
        modifiers,
        settings: store.settings,
        publishedVersion: store.settings.publishedVersion ?? 1,
      });
    } catch (err) {
      next(err);
    }
  });

  // 2. Auth Status (never leaks password or hash)
  app.get('/api/auth/status', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const envCreds = getEnvAdminCredentials();
      if (envCreds) {
        res.json({
          configured: true,
          usesEnvCredentials: true,
          defaultUsername: envCreds.username,
        });
        return;
      }
      const stored = await loadStoredAdminAuth();
      res.json({
        configured: stored !== null,
        usesEnvCredentials: false,
        defaultUsername: stored?.username ?? 'ADMINX',
      });
    } catch (err) {
      next(err);
    }
  });

  // 3. One-Time First-Run Admin Claim Route (locks permanently once claimed or when env is set)
  app.post('/api/auth/claim', async (req: Request, res: Response, next: NextFunction) => {
    if (claimInFlight) {
      res.status(409).json({ error: 'CLAIM_IN_PROGRESS' });
      return;
    }
    claimInFlight = true;
    try {
      if (getEnvAdminCredentials() || (await loadStoredAdminAuth()) !== null) {
        res.status(409).json({ error: 'ADMIN_ALREADY_CONFIGURED' });
        return;
      }
      const rawUsername =
        typeof req.body?.username === 'string' ? normalizeDigits(req.body.username).trim() : '';
      const rawPassword =
        typeof req.body?.password === 'string' ? normalizeDigits(req.body.password).trim() : '';
      const username = rawUsername || 'ADMINX';

      if (username.length < 2 || username.length > 50 || !/^[a-zA-Z0-9._@-]+$/.test(username)) {
        res.status(400).json({ error: 'INVALID_USERNAME' });
        return;
      }
      if (rawPassword.length < 8 || rawPassword.length > 128) {
        res.status(400).json({ error: 'WEAK_PASSWORD' });
        return;
      }

      const { salt, hash } = hashPassword(rawPassword);
      const recoveryCode = generateRecoveryCode();
      const recovery = hashPassword(normalizeRecoveryCode(recoveryCode));
      const now = new Date().toISOString();
      const record: StoredAdminAuth = {
        username,
        salt,
        hash,
        recoverySalt: recovery.salt,
        recoveryHash: recovery.hash,
        createdAt: now,
        updatedAt: now,
      };
      await persistStoredAdminAuth(record);

      const user: AdminUser = { uid: 'admin', username };
      const token = signSessionToken(user, record);
      setAdminSessionCookie(req, res, token);
      res.status(201).json({ token, user, recoveryCode });
    } catch (err) {
      next(err);
    } finally {
      claimInFlight = false;
    }
  });

  // 4. Server-Verified Username & Password Login
  app.post('/api/auth/login', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkLoginRateLimit(clientIp)) {
        res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' });
        return;
      }

      const rawUsername =
        typeof req.body?.username === 'string' ? normalizeDigits(req.body.username).trim() : '';
      const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';
      const normalizedPassword = normalizeDigits(rawPassword).trim();

      if (!rawUsername || !normalizedPassword) {
        res.status(400).json({ error: 'MISSING_CREDENTIALS' });
        return;
      }

      const envCreds = getEnvAdminCredentials();
      if (envCreds) {
        const userMatch = safeEqualString(rawUsername.toLowerCase(), envCreds.username.toLowerCase());
        const passMatch =
          safeEqualString(rawPassword, envCreds.password) ||
          safeEqualString(normalizedPassword, envCreds.password);
        if (!userMatch || !passMatch) {
          res.status(401).json({ error: 'INVALID_CREDENTIALS' });
          return;
        }
        loginAttempts.delete(clientIp);
        const user: AdminUser = { uid: 'admin', username: envCreds.username };
        const token = signSessionToken(user);
        setAdminSessionCookie(req, res, token);
        res.json({ token, user });
        return;
      }

      const stored = await loadStoredAdminAuth();
      if (!stored) {
        res.status(409).json({ error: 'ADMIN_NOT_CONFIGURED' });
        return;
      }

      const userMatch = safeEqualString(rawUsername.toLowerCase(), stored.username.toLowerCase());
      const passMatch =
        verifyPasswordScrypt(rawPassword, stored.salt, stored.hash) ||
        (normalizedPassword !== rawPassword &&
          verifyPasswordScrypt(normalizedPassword, stored.salt, stored.hash));
      if (!userMatch || !passMatch) {
        res.status(401).json({ error: 'INVALID_CREDENTIALS' });
        return;
      }

      loginAttempts.delete(clientIp);
      const user: AdminUser = { uid: 'admin', username: stored.username };
      const token = signSessionToken(user, stored);
      setAdminSessionCookie(req, res, token);
      res.json({ token, user });
    } catch (err) {
      next(err);
    }
  });

  // 4b. Password Recovery Reset (requires valid Recovery Code OR server-configured ADMIN_RESET_KEY)
  app.post('/api/auth/reset', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkLoginRateLimit(clientIp)) {
        res.status(429).json({ error: 'TOO_MANY_ATTEMPTS' });
        return;
      }
      if (getEnvAdminCredentials()) {
        res.status(400).json({ error: 'MANAGED_BY_ENV' });
        return;
      }

      const rawCode = typeof req.body?.recoveryCode === 'string' ? req.body.recoveryCode.trim() : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? normalizeDigits(req.body.newPassword).trim() : '';
      if (!rawCode) {
        res.status(400).json({ error: 'RECOVERY_CODE_REQUIRED' });
        return;
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({ error: 'WEAK_PASSWORD' });
        return;
      }

      const stored = await loadStoredAdminAuth();
      const envResetKey = process.env.ADMIN_RESET_KEY?.trim() || '';
      const matchesEnvResetKey = Boolean(envResetKey && safeEqualString(rawCode, envResetKey));
      const matchesRecoveryCode = Boolean(
        stored?.recoverySalt &&
          stored?.recoveryHash &&
          verifyPasswordScrypt(
            normalizeRecoveryCode(rawCode),
            stored.recoverySalt,
            stored.recoveryHash
          )
      );

      if (!matchesEnvResetKey && !matchesRecoveryCode) {
        res.status(401).json({ error: 'INVALID_RECOVERY_CODE' });
        return;
      }

      loginAttempts.delete(clientIp);
      const username = stored?.username || 'ADMINX';
      const { salt, hash } = hashPassword(newPassword);
      const nextRecoveryCode = generateRecoveryCode();
      const nextRecovery = hashPassword(normalizeRecoveryCode(nextRecoveryCode));
      const now = new Date().toISOString();
      const updated: StoredAdminAuth = {
        username,
        salt,
        hash,
        recoverySalt: nextRecovery.salt,
        recoveryHash: nextRecovery.hash,
        createdAt: stored?.createdAt || now,
        updatedAt: now,
      };
      await persistStoredAdminAuth(updated);

      const user: AdminUser = { uid: 'admin', username };
      const token = signSessionToken(user, updated);
      setAdminSessionCookie(req, res, token);
      res.json({ token, user, recoveryCode: nextRecoveryCode });
    } catch (err) {
      next(err);
    }
  });

  // 5. Verify Session (supports Bearer header or HttpOnly cookie)
  app.get('/api/auth/me', requireAdmin, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.adminUser });
  });

  // 5b. Clear HttpOnly Session Cookie
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearAdminSessionCookie(req, res);
    res.json({ ok: true });
  });

  // 6. Change Password (Authenticated Admin Only, when not env-locked)
  app.post(
    '/api/auth/change-password',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        if (getEnvAdminCredentials()) {
          res.status(400).json({ error: 'MANAGED_BY_ENV' });
          return;
        }
        const stored = await loadStoredAdminAuth();
        if (!stored) {
          res.status(409).json({ error: 'ADMIN_NOT_CONFIGURED' });
          return;
        }
        const rawCurrent =
          typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
        const normalizedCurrent = normalizeDigits(rawCurrent).trim();
        const newPassword =
          typeof req.body?.newPassword === 'string'
            ? normalizeDigits(req.body.newPassword).trim()
            : '';

        const currentOk =
          verifyPasswordScrypt(rawCurrent, stored.salt, stored.hash) ||
          (normalizedCurrent !== rawCurrent &&
            verifyPasswordScrypt(normalizedCurrent, stored.salt, stored.hash));
        if (!currentOk) {
          res.status(401).json({ error: 'INVALID_CREDENTIALS' });
          return;
        }
        if (newPassword.length < 8 || newPassword.length > 128) {
          res.status(400).json({ error: 'WEAK_PASSWORD' });
          return;
        }
        const { salt, hash } = hashPassword(newPassword);
        const nextRecoveryCode = generateRecoveryCode();
        const nextRecovery = hashPassword(normalizeRecoveryCode(nextRecoveryCode));
        const updated: StoredAdminAuth = {
          ...stored,
          salt,
          hash,
          recoverySalt: nextRecovery.salt,
          recoveryHash: nextRecovery.hash,
          updatedAt: new Date().toISOString(),
        };
        await persistStoredAdminAuth(updated);

        // Re-issue a fresh session token & cookie signed with the updated credential hash
        const user: AdminUser = { uid: 'admin', username: updated.username };
        const token = signSessionToken(user, updated);
        setAdminSessionCookie(req, res, token);
        res.json({ ok: true, token, user, recoveryCode: nextRecoveryCode });
      } catch (err) {
        next(err);
      }
    }
  );

  // ==========================================================================
  // Protected Admin Draft & Publishing API Routes
  // ==========================================================================

  app.get('/api/admin/draft', requireAdmin, async (_req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      res.json({
        categories: [...store.categories].sort((a, b) => a.sortOrder - b.sortOrder),
        products: [...store.products].sort((a, b) => a.sortOrder - b.sortOrder),
        modifiers: [...store.modifiers].sort((a, b) => a.sortOrder - b.sortOrder),
        settings: store.settings,
      });
    } catch (err) {
      next(err);
    }
  });

  // Categories CRUD
  app.post('/api/admin/categories', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      const id = generateSafeId('cat');
      const newCat: MenuCategory = {
        id,
        nameAr: clampString(req.body?.nameAr, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'قسم',
        nameEn: clampString(req.body?.nameEn, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'Category',
        subtitleAr: clampString(req.body?.subtitleAr, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX),
        subtitleEn: clampString(req.body?.subtitleEn, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX),
        imageUrl: sanitizeImageUrl(req.body?.imageUrl),
        sortOrder: Math.max(0, Math.min(10000, Number(req.body?.sortOrder) || 0)),
        visible: req.body?.visible !== undefined ? Boolean(req.body.visible) : true,
        ownerUid: adminId,
        createdAt: now,
        updatedAt: now,
      };
      store.categories.push(newCat);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.status(201).json({ id, category: newCat });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/admin/categories/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const idx = store.categories.findIndex((c) => c.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      const existing = store.categories[idx];
      const now = new Date().toISOString();
      store.categories[idx] = {
        ...existing,
        nameAr:
          req.body?.nameAr !== undefined
            ? clampString(req.body.nameAr, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'قسم'
            : existing.nameAr,
        nameEn:
          req.body?.nameEn !== undefined
            ? clampString(req.body.nameEn, SCHEMA_LIMITS.CATEGORY_NAME_MAX) || 'Category'
            : existing.nameEn,
        subtitleAr:
          req.body?.subtitleAr !== undefined
            ? clampString(req.body.subtitleAr, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX)
            : existing.subtitleAr,
        subtitleEn:
          req.body?.subtitleEn !== undefined
            ? clampString(req.body.subtitleEn, SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX)
            : existing.subtitleEn,
        imageUrl:
          req.body?.imageUrl !== undefined ? sanitizeImageUrl(req.body.imageUrl) : existing.imageUrl,
        sortOrder:
          req.body?.sortOrder !== undefined
            ? Math.max(0, Math.min(10000, Number(req.body.sortOrder) || 0))
            : existing.sortOrder,
        visible: req.body?.visible !== undefined ? Boolean(req.body.visible) : existing.visible,
        updatedAt: now,
      };
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/categories/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      store.categories = store.categories.filter((c) => c.id !== req.params.id);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/categories/swap', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const idA = typeof req.body?.idA === 'string' ? req.body.idA : '';
      const idB = typeof req.body?.idB === 'string' ? req.body.idB : '';
      const catA = store.categories.find((c) => c.id === idA);
      const catB = store.categories.find((c) => c.id === idB);
      if (!catA || !catB) {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      const orderA = catA.sortOrder;
      const orderB = catB.sortOrder === orderA ? orderA + 1 : catB.sortOrder;
      const now = new Date().toISOString();
      catA.sortOrder = orderB;
      catA.updatedAt = now;
      catB.sortOrder = orderA;
      catB.updatedAt = now;
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Products CRUD
  app.post('/api/admin/products', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      const id = generateSafeId('prod');
      const imageUrl = sanitizeImageUrl(req.body?.imageUrl);
      const newProd: MenuProduct = {
        id,
        categoryId: clampString(req.body?.categoryId, SCHEMA_LIMITS.ID_MAX),
        nameAr: clampString(req.body?.nameAr, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج',
        nameEn: clampString(req.body?.nameEn, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Product',
        descriptionAr: clampString(req.body?.descriptionAr, SCHEMA_LIMITS.PRODUCT_DESC_MAX),
        descriptionEn: clampString(req.body?.descriptionEn, SCHEMA_LIMITS.PRODUCT_DESC_MAX),
        price: clampOptionalNumber(req.body?.price, 0, SCHEMA_LIMITS.PRICE_MAX),
        largePrice: clampOptionalNumber(req.body?.largePrice, 0, SCHEMA_LIMITS.PRICE_MAX),
        smallSizeLabel: clampString(req.body?.smallSizeLabel, 30) || undefined,
        largeSizeLabel: clampString(req.body?.largeSizeLabel, 30) || undefined,
        volumeMl: clampOptionalNumber(req.body?.volumeMl, 1, SCHEMA_LIMITS.VOLUME_MAX),
        volumeApprox: Boolean(req.body?.volumeApprox),
        imageUrl,
        isPlaceholderImage: Boolean(req.body?.isPlaceholderImage || !imageUrl),
        available: req.body?.available !== undefined ? Boolean(req.body.available) : true,
        visible: req.body?.visible !== undefined ? Boolean(req.body.visible) : true,
        isApproved: req.body?.isApproved !== undefined ? Boolean(req.body.isApproved) : true,
        needsNameReview: Boolean(req.body?.needsNameReview),
        supportsModifiers: Boolean(req.body?.supportsModifiers),
        sortOrder: Math.max(0, Math.min(10000, Number(req.body?.sortOrder) || 0)),
        ownerUid: adminId,
        createdAt: now,
        updatedAt: now,
      };
      store.products.push(newProd);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.status(201).json({ id, product: newProd });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const idx = store.products.findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      const existing = store.products[idx];
      const now = new Date().toISOString();
      store.products[idx] = {
        ...existing,
        categoryId:
          req.body?.categoryId !== undefined
            ? clampString(req.body.categoryId, SCHEMA_LIMITS.ID_MAX)
            : existing.categoryId,
        nameAr:
          req.body?.nameAr !== undefined
            ? clampString(req.body.nameAr, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج'
            : existing.nameAr,
        nameEn:
          req.body?.nameEn !== undefined
            ? clampString(req.body.nameEn, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'Product'
            : existing.nameEn,
        descriptionAr:
          req.body?.descriptionAr !== undefined
            ? clampString(req.body.descriptionAr, SCHEMA_LIMITS.PRODUCT_DESC_MAX)
            : existing.descriptionAr,
        descriptionEn:
          req.body?.descriptionEn !== undefined
            ? clampString(req.body.descriptionEn, SCHEMA_LIMITS.PRODUCT_DESC_MAX)
            : existing.descriptionEn,
        price:
          req.body?.price !== undefined
            ? clampOptionalNumber(req.body.price, 0, SCHEMA_LIMITS.PRICE_MAX)
            : existing.price,
        largePrice:
          req.body?.largePrice !== undefined
            ? clampOptionalNumber(req.body.largePrice, 0, SCHEMA_LIMITS.PRICE_MAX)
            : existing.largePrice,
        smallSizeLabel:
          req.body?.smallSizeLabel !== undefined
            ? clampString(req.body.smallSizeLabel, 30) || undefined
            : existing.smallSizeLabel,
        largeSizeLabel:
          req.body?.largeSizeLabel !== undefined
            ? clampString(req.body.largeSizeLabel, 30) || undefined
            : existing.largeSizeLabel,
        volumeMl:
          req.body?.volumeMl !== undefined
            ? clampOptionalNumber(req.body.volumeMl, 1, SCHEMA_LIMITS.VOLUME_MAX)
            : existing.volumeMl,
        volumeApprox:
          req.body?.volumeApprox !== undefined
            ? Boolean(req.body.volumeApprox)
            : existing.volumeApprox,
        imageUrl:
          req.body?.imageUrl !== undefined ? sanitizeImageUrl(req.body.imageUrl) : existing.imageUrl,
        isPlaceholderImage:
          req.body?.isPlaceholderImage !== undefined
            ? Boolean(req.body.isPlaceholderImage)
            : existing.isPlaceholderImage,
        available:
          req.body?.available !== undefined ? Boolean(req.body.available) : existing.available,
        visible: req.body?.visible !== undefined ? Boolean(req.body.visible) : existing.visible,
        isApproved:
          req.body?.isApproved !== undefined ? Boolean(req.body.isApproved) : existing.isApproved,
        needsNameReview:
          req.body?.needsNameReview !== undefined
            ? Boolean(req.body.needsNameReview)
            : existing.needsNameReview,
        supportsModifiers:
          req.body?.supportsModifiers !== undefined
            ? Boolean(req.body.supportsModifiers)
            : existing.supportsModifiers,
        sortOrder:
          req.body?.sortOrder !== undefined
            ? Math.max(0, Math.min(10000, Number(req.body.sortOrder) || 0))
            : existing.sortOrder,
        updatedAt: now,
      };
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/products/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      store.products = store.products.filter((p) => p.id !== req.params.id);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/products/swap', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const idA = typeof req.body?.idA === 'string' ? req.body.idA : '';
      const idB = typeof req.body?.idB === 'string' ? req.body.idB : '';
      const prodA = store.products.find((p) => p.id === idA);
      const prodB = store.products.find((p) => p.id === idB);
      if (!prodA || !prodB) {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      const orderA = prodA.sortOrder;
      const orderB = prodB.sortOrder === orderA ? orderA + 1 : prodB.sortOrder;
      const now = new Date().toISOString();
      prodA.sortOrder = orderB;
      prodA.updatedAt = now;
      prodB.sortOrder = orderA;
      prodB.updatedAt = now;
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Modifiers CRUD
  app.post('/api/admin/modifiers', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      const id = generateSafeId('mod');
      const modType =
        req.body?.type === 'flavor' || req.body?.type === 'option' || req.body?.type === 'topping'
          ? req.body.type
          : 'topping';
      const rawIds: unknown[] = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
      const productIds = rawIds
        .filter((x): x is string => typeof x === 'string' && SCHEMA_LIMITS.ID_REGEX.test(x))
        .slice(0, SCHEMA_LIMITS.MODIFIER_PRODUCT_IDS_MAX);
      const newMod: MenuModifier = {
        id,
        type: modType,
        nameAr: clampString(req.body?.nameAr, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'خيار',
        nameEn: clampString(req.body?.nameEn, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'Option',
        price: clampOptionalNumber(req.body?.price, 0, 10000),
        productIds,
        imageUrl: sanitizeImageUrl(req.body?.imageUrl),
        active: req.body?.active !== undefined ? Boolean(req.body.active) : true,
        isApproved: req.body?.isApproved !== undefined ? Boolean(req.body.isApproved) : true,
        sortOrder: Math.max(0, Math.min(10000, Number(req.body?.sortOrder) || 0)),
        ownerUid: adminId,
        createdAt: now,
        updatedAt: now,
      };
      store.modifiers.push(newMod);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.status(201).json({ id, modifier: newMod });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/admin/modifiers/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const idx = store.modifiers.findIndex((m) => m.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'NOT_FOUND' });
        return;
      }
      const existing = store.modifiers[idx];
      const now = new Date().toISOString();
      const nextProductIds = Array.isArray(req.body?.productIds)
        ? (req.body.productIds as unknown[])
            .filter((x): x is string => typeof x === 'string' && SCHEMA_LIMITS.ID_REGEX.test(x))
            .slice(0, SCHEMA_LIMITS.MODIFIER_PRODUCT_IDS_MAX)
        : existing.productIds;
      store.modifiers[idx] = {
        ...existing,
        type:
          req.body?.type === 'flavor' || req.body?.type === 'option' || req.body?.type === 'topping'
            ? req.body.type
            : existing.type,
        nameAr:
          req.body?.nameAr !== undefined
            ? clampString(req.body.nameAr, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'خيار'
            : existing.nameAr,
        nameEn:
          req.body?.nameEn !== undefined
            ? clampString(req.body.nameEn, SCHEMA_LIMITS.MODIFIER_NAME_MAX) || 'Option'
            : existing.nameEn,
        price:
          req.body?.price !== undefined
            ? clampOptionalNumber(req.body.price, 0, 10000)
            : existing.price,
        productIds: nextProductIds,
        imageUrl:
          req.body?.imageUrl !== undefined
            ? sanitizeImageUrl(req.body.imageUrl)
            : existing.imageUrl ?? '',
        active: req.body?.active !== undefined ? Boolean(req.body.active) : existing.active,
        isApproved:
          req.body?.isApproved !== undefined ? Boolean(req.body.isApproved) : existing.isApproved,
        sortOrder:
          req.body?.sortOrder !== undefined
            ? Math.max(0, Math.min(10000, Number(req.body.sortOrder) || 0))
            : existing.sortOrder,
        updatedAt: now,
      };
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/admin/modifiers/:id', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      store.modifiers = store.modifiers.filter((m) => m.id !== req.params.id);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: true,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Settings, Publish, Restore
  app.patch(
    '/api/admin/settings/topping-price',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const store = await loadMenuStore();
        const adminId = req.adminUser?.username || 'admin';
        const safePrice = Math.max(0, Math.min(1000, Number(req.body?.price) || 0));
        const now = new Date().toISOString();
        store.settings = {
          ...store.settings,
          defaultToppingPrice: safePrice,
          hasUnpublishedChanges: true,
          updatedBy: adminId,
          updatedAt: now,
        };
        await persistMenuStore(store);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/settings/store-info',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const store = await loadMenuStore();
        const adminId = req.adminUser?.username || 'admin';
        const now = new Date().toISOString();
        const rawMapsUrl = clampString(req.body?.mapsUrl, 300);
        const safeMapsUrl =
          rawMapsUrl && /^https?:\/\//i.test(rawMapsUrl) ? rawMapsUrl : '';
        const cleanHandle = (v: unknown) =>
          clampString(v, 60).replace(/^@+/, '').replace(/\s+/g, '');

        store.settings = {
          ...store.settings,
          contactPhone: clampString(req.body?.contactPhone, 30),
          whatsappNumber: clampString(req.body?.whatsappNumber, 30),
          locationAr: clampString(req.body?.locationAr, 160),
          locationEn: clampString(req.body?.locationEn, 160),
          mapsUrl: safeMapsUrl,
          workingHoursAr: clampString(req.body?.workingHoursAr, 140),
          workingHoursEn: clampString(req.body?.workingHoursEn, 140),
          instagramHandle: cleanHandle(req.body?.instagramHandle),
          tiktokHandle: cleanHandle(req.body?.tiktokHandle),
          snapchatHandle: cleanHandle(req.body?.snapchatHandle),
          updatedBy: adminId,
          updatedAt: now,
        };
        await persistMenuStore(store);
        res.json({ ok: true, settings: store.settings });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/settings/auto-print',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const store = await loadMenuStore();
        const adminId = req.adminUser?.username || 'admin';
        const enabled = req.body?.enabled !== false;
        store.settings = {
          ...store.settings,
          autoPrintThermalReceipt: enabled,
          updatedBy: adminId,
          updatedAt: new Date().toISOString(),
        };
        await persistMenuStore(store);
        res.json({ ok: true, autoPrintThermalReceipt: enabled });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/settings/promo-board',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const store = await loadMenuStore();
        const adminId = req.adminUser?.username || 'admin';
        const now = new Date().toISOString();

        const validThemes = new Set<PromoTheme>(['obsidian', 'ivory', 'emerald', 'amber']);
        const validTargets = new Set<PromoCtaTargetType>(['none', 'category', 'product']);

        const rawEnabled = Boolean(req.body?.enabled);
        const rawRotate = Number(req.body?.autoRotateSec);
        const safeRotate =
          Number.isFinite(rawRotate) && rawRotate >= 4
            ? Math.min(20, Math.round(rawRotate))
            : 0;

        const rawSlides: unknown[] = Array.isArray(req.body?.slides) ? req.body.slides : [];
        const sanitizedSlides: PromoSlide[] = [];

        for (const item of rawSlides.slice(0, 6)) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const rawId = typeof rec.id === 'string' ? rec.id.trim() : '';
          const id =
            rawId && rawId.length <= SCHEMA_LIMITS.ID_MAX && SCHEMA_LIMITS.ID_REGEX.test(rawId)
              ? rawId
              : generateSafeId('promo');

          const theme: PromoTheme =
            typeof rec.theme === 'string' && validThemes.has(rec.theme as PromoTheme)
              ? (rec.theme as PromoTheme)
              : 'obsidian';

          const ctaTargetType: PromoCtaTargetType =
            typeof rec.ctaTargetType === 'string' &&
            validTargets.has(rec.ctaTargetType as PromoCtaTargetType)
              ? (rec.ctaTargetType as PromoCtaTargetType)
              : 'none';

          const rawTargetId = typeof rec.ctaTargetId === 'string' ? rec.ctaTargetId.trim() : '';
          const ctaTargetId =
            ctaTargetType !== 'none' &&
            rawTargetId &&
            rawTargetId.length <= SCHEMA_LIMITS.ID_MAX &&
            SCHEMA_LIMITS.ID_REGEX.test(rawTargetId)
              ? rawTargetId
              : '';

          sanitizedSlides.push({
            id,
            active: rec.active !== undefined ? Boolean(rec.active) : true,
            eyebrowAr: clampString(rec.eyebrowAr, 60),
            eyebrowEn: clampString(rec.eyebrowEn, 60),
            titleAr: clampString(rec.titleAr, 140),
            titleEn: clampString(rec.titleEn, 140),
            subtitleAr: clampString(rec.subtitleAr, 280),
            subtitleEn: clampString(rec.subtitleEn, 280),
            highlightAr: clampString(rec.highlightAr, 48),
            highlightEn: clampString(rec.highlightEn, 48),
            validUntilAr: clampString(rec.validUntilAr, 100),
            validUntilEn: clampString(rec.validUntilEn, 100),
            ctaLabelAr: clampString(rec.ctaLabelAr, 48),
            ctaLabelEn: clampString(rec.ctaLabelEn, 48),
            ctaTargetType: ctaTargetId ? ctaTargetType : 'none',
            ctaTargetId,
            imageUrl: sanitizeImageUrl(rec.imageUrl),
            theme,
          });
        }

        const validSpeeds = new Set<PromoTickerSpeed>(['slow', 'normal', 'fast']);
        const tickerSpeed: PromoTickerSpeed =
          typeof req.body?.tickerSpeed === 'string' &&
          validSpeeds.has(req.body.tickerSpeed as PromoTickerSpeed)
            ? (req.body.tickerSpeed as PromoTickerSpeed)
            : 'normal';

        const prevPromo = store.settings.promoBoard;
        const keptPriceModeEnabled =
          req.body?.keptPriceModeEnabled !== undefined
            ? Boolean(req.body.keptPriceModeEnabled)
            : Boolean(prevPromo?.keptPriceModeEnabled);
        const requestedLaunchEnabled =
          req.body?.launchDiscountEnabled !== undefined
            ? Boolean(req.body.launchDiscountEnabled)
            : Boolean(prevPromo?.launchDiscountEnabled);
        // Never allow temporary launch discount to double-stack on top of permanent "ثبّتناه" mode
        const launchDiscountEnabled = keptPriceModeEnabled ? false : requestedLaunchEnabled;
        const launchDiscountPercent = clampDiscountPercent(
          req.body?.launchDiscountPercent ??
            prevPromo?.launchDiscountPercent ??
            DEFAULT_LAUNCH_DISCOUNT_PERCENT
        );
        const rawKeptSigPrice = Number(
          req.body?.keptSignaturePrice ??
            prevPromo?.keptSignaturePrice ??
            DEFAULT_KEPT_SIGNATURE_PRICE
        );
        const keptSignaturePrice =
          Number.isFinite(rawKeptSigPrice) && rawKeptSigPrice > 0 && rawKeptSigPrice <= 1000
            ? roundSar(rawKeptSigPrice)
            : DEFAULT_KEPT_SIGNATURE_PRICE;

        const nextPromoBoard: PromoBoardConfig = {
          enabled: rawEnabled,
          showShowcaseBoard:
            req.body?.showShowcaseBoard !== undefined ? Boolean(req.body.showShowcaseBoard) : false,
          tickerEnabled:
            req.body?.tickerEnabled !== undefined ? Boolean(req.body.tickerEnabled) : true,
          tickerTextAr: clampString(req.body?.tickerTextAr, 360),
          tickerTextEn: clampString(req.body?.tickerTextEn, 360),
          tickerSpeed,
          autoRotateSec: safeRotate,
          slides: sanitizedSlides,
          launchDiscountEnabled,
          launchDiscountPercent,
          keptPriceModeEnabled,
          keptSignaturePrice,
        };

        store.settings = {
          ...store.settings,
          publishedVersion: (store.settings.publishedVersion || 1) + 1,
          promoBoard: nextPromoBoard,
          updatedBy: adminId,
          updatedAt: now,
        };
        await persistMenuStore(store);
        res.json({ ok: true, promoBoard: nextPromoBoard, settings: store.settings });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/admin/publish', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      const validCatIds = new Set(store.categories.map((c) => c.id));
      store.publishedCategories = structuredClone(store.categories);
      store.publishedProducts = structuredClone(
        store.products.filter((p) => validCatIds.has(p.categoryId))
      );
      store.publishedModifiers = structuredClone(store.modifiers);
      store.settings = {
        ...store.settings,
        publishedVersion: (store.settings.publishedVersion ?? 0) + 1,
        hasUnpublishedChanges: false,
        lastPublishedAt: now,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/restore-published', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const store = await loadMenuStore();
      const adminId = req.adminUser?.username || 'admin';
      const now = new Date().toISOString();
      store.categories = structuredClone(store.publishedCategories);
      store.products = structuredClone(store.publishedProducts);
      store.modifiers = structuredClone(store.publishedModifiers);
      store.settings = {
        ...store.settings,
        hasUnpublishedChanges: false,
        updatedBy: adminId,
        updatedAt: now,
      };
      await persistMenuStore(store);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/admin/restore-defaults', requireAdmin, async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const adminId = req.adminUser?.username || 'admin';
      const current = await loadMenuStore();
      const fresh = buildInitialMenuStore();
      fresh.settings = {
        ...fresh.settings,
        publishedVersion: (current.settings.publishedVersion ?? 0) + 1,
        hasUnpublishedChanges: false,
        updatedBy: adminId,
      };
      await persistMenuStore(fresh);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ==========================================================================
  // Customer Loyalty System (Tawked Verify SMS OTP — Signature Cup 5 + 1 Free)
  // ==========================================================================

  app.get('/api/loyalty/status', (_req: Request, res: Response) => {
    const config = getTawkedConfigStatus();
    res.json({
      configured: config.configured,
      mode: config.mode,
      stampsRequired: LOYALTY_STAMPS_REQUIRED,
    });
  });

  app.get('/api/loyalty/me', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const phone = await resolveVerifiedLoyaltyPhone(req, false);
      if (!phone) {
        res.json({ authenticated: false, member: null });
        return;
      }
      const member = await getLoyaltyMemberByPhone(DATA_DIR, phone);
      if (!member) {
        res.json({ authenticated: false, member: null });
        return;
      }
      res.json({ authenticated: true, member });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/loyalty/otp/start', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (
        !checkRateLimitMap(
          loyaltyOtpStartAttempts,
          clientIp,
          LOYALTY_OTP_WINDOW_MS,
          LOYALTY_OTP_IP_MAX
        )
      ) {
        res.status(429).json({ error: 'TOO_MANY_OTP_REQUESTS' });
        return;
      }

      const rawPhone = clampString(req.body?.phone, 30);
      const reqLang = req.body?.lang === 'en' ? 'en' : 'ar';
      const result = await startTawkedOtp(DATA_DIR, rawPhone, reqLang);
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof LoyaltyApiError) {
        res.status(err.statusCode).json({
          error: err.code,
          ...(err.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {}),
        });
        return;
      }
      next(err);
    }
  });

  app.post('/api/loyalty/otp/verify', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (
        !checkRateLimitMap(
          loyaltyOtpVerifyAttempts,
          clientIp,
          LOYALTY_OTP_WINDOW_MS,
          LOYALTY_VERIFY_IP_MAX
        )
      ) {
        res.status(429).json({ error: 'TOO_MANY_OTP_ATTEMPTS' });
        return;
      }

      const verificationId = clampString(req.body?.verificationId, 128);
      const code = clampString(req.body?.code, 12);
      const name = clampString(req.body?.name, 60);

      const member = await verifyTawkedOtpAndLogin(DATA_DIR, verificationId, code, name);
      const stored = getEnvAdminCredentials() ? null : await loadStoredAdminAuth();
      const token = signLoyaltySessionToken(member.phone, stored);
      setLoyaltySessionCookie(req, res, token);

      res.json({ member, token });
    } catch (err) {
      if (err instanceof LoyaltyApiError) {
        res.status(err.statusCode).json({ error: err.code });
        return;
      }
      next(err);
    }
  });

  app.post('/api/loyalty/logout', (req: Request, res: Response) => {
    if (!passesCookieCsrfCheck(req)) {
      res.status(403).json({ error: 'CSRF_CHECK_FAILED' });
      return;
    }
    clearLoyaltySessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get(
    '/api/admin/loyalty',
    requireAdmin,
    async (_req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const overview = await listLoyaltyMembersForAdmin(DATA_DIR);
        res.json(overview);
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/loyalty/members/:phone',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const phone05 = normalizeSaudiMobile05(String(req.params.phone || ''));
        if (!phone05) {
          res.status(400).json({ error: 'INVALID_SAUDI_PHONE' });
          return;
        }
        const cleanName = clampString(req.body?.name, 60);
        if (!cleanName) {
          res.status(400).json({ error: 'NAME_REQUIRED' });
          return;
        }
        const updated = await updateLoyaltyMemberProfileName(DATA_DIR, phone05, cleanName, false);
        if (!updated) {
          res.status(404).json({ error: 'MEMBER_NOT_FOUND' });
          return;
        }
        res.json({ ok: true, member: updated });
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin-only loyalty lookup by Saudi mobile (used by Cashier Manual Order screen)
  app.get(
    '/api/admin/loyalty/lookup',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const rawPhone = typeof req.query.phone === 'string' ? req.query.phone : '';
        const phone05 = normalizeSaudiMobile05(rawPhone);
        if (!phone05) {
          res.status(400).json({ error: 'INVALID_SAUDI_PHONE' });
          return;
        }
        const member = await getLoyaltyMemberByPhone(DATA_DIR, phone05);
        res.json({
          phone: phone05,
          exists: Boolean(member),
          member,
          stampsRequired: LOYALTY_STAMPS_REQUIRED,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Shared server-authoritative order line validation & pricing builder
  function buildValidatedOrderLines(
    rawItems: unknown[],
    publishedProducts: MenuProduct[],
    publishedModifiers: MenuModifier[],
    defaultToppingPrice: number,
    activePromoBoard: PromoBoardConfig | undefined
  ): { lines: OrderLineItem[]; error?: string } {
    const validatedLines: OrderLineItem[] = [];

    const resolveFoodDefaultSize = (pid: string, sz: 'small' | 'large'): string => {
      if (pid === 'prod_snack_pancake') return sz === 'large' ? '12 قطعة' : '8 قطع';
      if (pid === 'prod_snack_fries') return sz === 'large' ? '~220 جم' : '~150 جم';
      if (pid === 'prod_snack_lahoh') return sz === 'large' ? '~250 جم' : '~180 جم';
      return sz === 'large' ? '~250 جم' : '~180 جم';
    };

    const cleanSizeLabel = (raw: string | undefined, pid: string, sz: 'small' | 'large'): string => {
      const trimmed = (raw || '').trim();
      if (!trimmed || /oz/i.test(trimmed)) {
        return resolveFoodDefaultSize(pid, sz);
      }
      return trimmed;
    };

    for (let i = 0; i < rawItems.length; i += 1) {
      const entry = rawItems[i] as Record<string, unknown> | null;
      if (!entry || typeof entry !== 'object') {
        return { lines: [], error: 'INVALID_ITEM' };
      }

      const kind = entry.kind === 'sauce' ? 'sauce' : 'product';
      const itemId = typeof entry.itemId === 'string' ? entry.itemId.trim() : '';
      const rawQty = Number(entry.quantity);
      if (!itemId || !Number.isInteger(rawQty) || rawQty < 1 || rawQty > 20) {
        return { lines: [], error: 'INVALID_QUANTITY' };
      }

      if (kind === 'sauce') {
        const sauce = publishedModifiers.find((m) => m.id === itemId && m.type === 'topping');
        if (!sauce) {
          return { lines: [], error: 'ITEM_UNAVAILABLE' };
        }
        const rawUnitPrice = sauce.price ?? defaultToppingPrice;
        const priced = resolveItemPricing(rawUnitPrice, activePromoBoard);
        validatedLines.push({
          lineId: generateSafeId('line'),
          kind: 'sauce',
          itemId: sauce.id,
          nameAr: sauce.nameAr,
          nameEn: sauce.nameEn,
          size: 'standard',
          sizeLabel: '60 ml',
          unitPrice: priced.finalPrice,
          originalUnitPrice: priced.originalPrice,
          quantity: rawQty,
          lineTotal: roundSar(priced.finalPrice * rawQty),
          originalLineTotal: roundSar(priced.originalPrice * rawQty),
        });
        continue;
      }

      const product = publishedProducts.find((p) => p.id === itemId);
      if (!product) {
        return { lines: [], error: 'ITEM_UNAVAILABLE' };
      }

      const hasDualSize =
        product.price !== null &&
        product.largePrice !== null &&
        product.largePrice !== undefined;

      let resolvedSize: OrderItemSize = 'standard';
      let sizeLabel: string | undefined;
      let basePrice = product.price ?? 0;

      if (hasDualSize) {
        if (entry.size === 'large') {
          resolvedSize = 'large';
          sizeLabel = cleanSizeLabel(product.largeSizeLabel, product.id, 'large');
          basePrice = product.largePrice ?? basePrice;
        } else {
          resolvedSize = 'small';
          sizeLabel = cleanSizeLabel(product.smallSizeLabel, product.id, 'small');
          basePrice = product.price ?? 0;
        }
      } else if (product.id === 'prod_special_cheesecake') {
        sizeLabel = 'قطعة (~180 جم)';
      } else if (product.volumeMl !== null) {
        sizeLabel = `${product.volumeApprox ? '~' : ''}${product.volumeMl} ml`;
      }

      let cupChoice: { id: string; nameAr: string; nameEn: string } | null = null;
      let bowlChoice: { id: string; nameAr: string; nameEn: string } | null = null;
      let extraFinalPrice = 0;
      let extraOriginalPrice = 0;

      if (typeof entry.cupModifierId === 'string' && entry.cupModifierId.trim()) {
        const cupMod = publishedModifiers.find(
          (m) =>
            m.id === entry.cupModifierId &&
            m.type === 'flavor' &&
            m.productIds.includes(product.id)
        );
        if (cupMod) {
          cupChoice = { id: cupMod.id, nameAr: cupMod.nameAr, nameEn: cupMod.nameEn };
          const modPriced = resolveItemPricing(cupMod.price ?? 0, activePromoBoard);
          extraFinalPrice += modPriced.finalPrice;
          extraOriginalPrice += modPriced.originalPrice;
        }
      }

      if (typeof entry.bowlModifierId === 'string' && entry.bowlModifierId.trim()) {
        const bowlMod = publishedModifiers.find(
          (m) =>
            m.id === entry.bowlModifierId &&
            m.type === 'option' &&
            m.productIds.includes(product.id)
        );
        if (bowlMod) {
          bowlChoice = { id: bowlMod.id, nameAr: bowlMod.nameAr, nameEn: bowlMod.nameEn };
          const modPriced = resolveItemPricing(bowlMod.price ?? 0, activePromoBoard);
          extraFinalPrice += modPriced.finalPrice;
          extraOriginalPrice += modPriced.originalPrice;
        }
      }

      const extraSauces: OrderSauceRef[] = [];
      if (Array.isArray(entry.sauceIds)) {
        const uniqueIds = Array.from(
          new Set(
            (entry.sauceIds as unknown[]).filter(
              (s): s is string => typeof s === 'string' && SCHEMA_LIMITS.ID_REGEX.test(s)
            )
          )
        ).slice(0, 10);
        for (const sId of uniqueIds) {
          const sauceMod = publishedModifiers.find((m) => m.id === sId && m.type === 'topping');
          if (sauceMod) {
            const rawSPrice = sauceMod.price ?? defaultToppingPrice;
            const sPriced = resolveItemPricing(rawSPrice, activePromoBoard);
            extraSauces.push({
              id: sauceMod.id,
              nameAr: sauceMod.nameAr,
              nameEn: sauceMod.nameEn,
              price: sPriced.finalPrice,
              originalPrice: sPriced.originalPrice,
            });
            extraFinalPrice += sPriced.finalPrice;
            extraOriginalPrice += sPriced.originalPrice;
          }
        }
      }

      const basePriced = resolveItemPricing(basePrice, activePromoBoard, {
        isSignatureCup: product.id === LOYALTY_SIGNATURE_PRODUCT_ID,
      });
      const unitPrice = roundSar(basePriced.finalPrice + extraFinalPrice);
      const originalUnitPrice = roundSar(basePriced.originalPrice + extraOriginalPrice);
      validatedLines.push({
        lineId: generateSafeId('line'),
        kind: 'product',
        itemId: product.id,
        nameAr: product.nameAr,
        nameEn: product.nameEn,
        size: resolvedSize,
        sizeLabel,
        cupChoice,
        bowlChoice,
        extraSauces: extraSauces.length > 0 ? extraSauces : undefined,
        unitPrice,
        originalUnitPrice,
        quantity: rawQty,
        lineTotal: roundSar(unitPrice * rawQty),
        originalLineTotal: roundSar(originalUnitPrice * rawQty),
      });
    }

    return { lines: validatedLines };
  }

  // ==========================================================================
  // Public Customer Ordering & Status Tracking Routes
  // ==========================================================================

  app.post('/api/orders', async (req: Request, res: Response, next: NextFunction) => {
    try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkOrderRateLimit(clientIp)) {
      res.status(429).json({ error: 'TOO_MANY_ORDERS' });
      return;
    }

    const customerName = clampString(req.body?.customerName, 60);
    const rawCustomerPhone = clampString(req.body?.customerPhone, 30);
    const notes = clampString(req.body?.notes, 250);
    const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!customerName) {
      res.status(400).json({ error: 'CUSTOMER_NAME_REQUIRED' });
      return;
    }

    // Normalize Arabic/Persian digits and validate Saudi mobile format (05XXXXXXXX)
    const normalizedPhoneDigits = rawCustomerPhone
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[\s\-().+]/g, '');
    if (!normalizedPhoneDigits) {
      res.status(400).json({ error: 'CUSTOMER_PHONE_REQUIRED' });
      return;
    }
    let customerPhone = normalizedPhoneDigits;
    if (customerPhone.startsWith('00966') && customerPhone.length === 14) {
      customerPhone = `0${customerPhone.slice(5)}`;
    } else if (customerPhone.startsWith('966') && customerPhone.length === 12) {
      customerPhone = `0${customerPhone.slice(3)}`;
    }
    if (!/^05\d{8}$/.test(customerPhone)) {
      res.status(400).json({ error: 'INVALID_SAUDI_PHONE' });
      return;
    }

    if (rawItems.length === 0 || rawItems.length > 30) {
      res.status(400).json({ error: 'INVALID_ITEMS' });
      return;
    }

    const menuStore = await loadMenuStore();
    const publishedProducts = menuStore.publishedProducts.filter(
      (p) => p.visible && p.isApproved && p.available
    );
    const publishedModifiers = menuStore.publishedModifiers.filter(
      (m) => m.active && m.isApproved
    );
    const defaultToppingPrice = menuStore.settings.defaultToppingPrice ?? 3;
    const activePromoBoard = menuStore.settings.promoBoard;
    const activeLaunchPct = getActiveLaunchDiscountPercent(activePromoBoard);

    const lineResult = buildValidatedOrderLines(
      rawItems,
      publishedProducts,
      publishedModifiers,
      defaultToppingPrice,
      activePromoBoard
    );
    if (lineResult.error) {
      res.status(400).json({ error: lineResult.error });
      return;
    }
    const validatedLines = lineResult.lines;

    const subtotalBeforeDiscount = roundSar(
      validatedLines.reduce((sum, line) => sum + (line.originalLineTotal ?? line.lineTotal), 0)
    );
    let totalAmount = roundSar(
      validatedLines.reduce((sum, line) => sum + line.lineTotal, 0)
    );
    const launchDiscountAmount = roundSar(Math.max(0, subtotalBeforeDiscount - totalAmount));

    // Optional Loyalty Integration (Signature Cup 5 + 1 Free — verified members only)
    const verifiedLoyaltyPhone = await resolveVerifiedLoyaltyPhone(req, true);
    const isVerifiedLoyaltyMatch = Boolean(
      verifiedLoyaltyPhone && verifiedLoyaltyPhone === customerPhone
    );
    const wantsRedeemFreeCup = req.body?.redeemFreeSignatureCup === true;

    const signatureLines = validatedLines.filter(
      (line) => line.kind === 'product' && line.itemId === LOYALTY_SIGNATURE_PRODUCT_ID
    );
    const totalSignatureCups = signatureLines.reduce((sum, line) => sum + line.quantity, 0);

    let loyaltyRedeemedFreeCups = 0;
    let loyaltyDiscountAmount = 0;
    let updatedLoyaltyMember = null;

    if (wantsRedeemFreeCup) {
      if (!isVerifiedLoyaltyMatch || !verifiedLoyaltyPhone) {
        res.status(401).json({ error: 'LOYALTY_LOGIN_REQUIRED' });
        return;
      }
      if (totalSignatureCups < 1) {
        res.status(400).json({ error: 'LOYALTY_SIGNATURE_CUP_REQUIRED' });
        return;
      }

      const redeemedMember = await redeemOneFreeSignatureCup(
        DATA_DIR,
        verifiedLoyaltyPhone,
        customerName
      );
      if (!redeemedMember) {
        res.status(400).json({ error: 'NO_FREE_CUP_AVAILABLE' });
        return;
      }

      const sigProduct = publishedProducts.find((p) => p.id === LOYALTY_SIGNATURE_PRODUCT_ID);
      const effectiveSigPrice = resolveItemPricing(sigProduct?.price ?? 30, activePromoBoard, {
        isSignatureCup: true,
      }).finalPrice;
      const firstSigLine = signatureLines[0];
      loyaltyDiscountAmount = roundSar(
        Math.min(effectiveSigPrice, firstSigLine.unitPrice, totalAmount)
      );
      loyaltyRedeemedFreeCups = 1;
      totalAmount = roundSar(Math.max(0, totalAmount - loyaltyDiscountAmount));
      updatedLoyaltyMember = redeemedMember;
    } else if (isVerifiedLoyaltyMatch && verifiedLoyaltyPhone) {
      updatedLoyaltyMember = await updateLoyaltyMemberProfileName(
        DATA_DIR,
        verifiedLoyaltyPhone,
        customerName,
        true
      );
    }

    const paidSignatureCups = Math.max(0, totalSignatureCups - loyaltyRedeemedFreeCups);

    const now = new Date().toISOString();
    const ordersStore = await loadOrdersStore();
    const orderNumber = ordersStore.nextOrderNumber;
    ordersStore.nextOrderNumber = orderNumber + 1;

    const trackingToken = crypto.randomBytes(16).toString('hex');
    const record: StoredOrderRecord = {
      id: generateSafeId('ord'),
      orderNumber,
      customerName,
      customerPhone,
      notes,
      items: validatedLines,
      ...(launchDiscountAmount > 0 && activeLaunchPct > 0
        ? {
            subtotalBeforeDiscount,
            launchDiscountPercent: activeLaunchPct,
            launchDiscountAmount,
            launchCampaignLabelAr: LAUNCH_CAMPAIGN_LABEL.ar,
            launchCampaignLabelEn: LAUNCH_CAMPAIGN_LABEL.en,
          }
        : {}),
      totalAmount,
      currency: 'SAR',
      status: 'new',
      createdAt: now,
      updatedAt: now,
      trackingToken,
      ...(isVerifiedLoyaltyMatch && verifiedLoyaltyPhone
        ? {
            loyaltyMemberPhone: verifiedLoyaltyPhone,
            loyaltyPendingStamps: paidSignatureCups,
            loyaltyStampsCredited: false,
            ...(loyaltyRedeemedFreeCups > 0
              ? {
                  loyaltyRedeemedFreeCups,
                  loyaltyDiscountAmount,
                  loyaltyFreeCupRefunded: false,
                }
              : {}),
          }
        : {}),
    };

    ordersStore.orders.unshift(record);
    await persistOrdersStore(ordersStore);

    res.status(201).json({
      order: toPublicOrder(record),
      trackingToken,
      loyaltyMember: updatedLoyaltyMember,
    });
    } catch (err) {
      next(err);
    }
  });

  // Token-gated live status check (returns ONLY status + order number, zero customer PII)
  app.get('/api/orders/:id/status', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
      if (!token) {
        res.status(401).json({ error: 'MISSING_TOKEN' });
        return;
      }
      const ordersStore = await loadOrdersStore();
      const found = ordersStore.orders.find((o) => o.id === req.params.id);
      if (!found || !safeEqualString(token, found.trackingToken)) {
        res.status(404).json({ error: 'ORDER_NOT_FOUND' });
        return;
      }
      res.json({
        id: found.id,
        orderNumber: found.orderNumber,
        status: found.status,
        updatedAt: found.updatedAt,
      });
    } catch (err) {
      next(err);
    }
  });

  // Public VAPID key for registering browser Web Push notifications
  app.get('/api/push/vapid-public-key', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const keys = await getOrCreateVapidKeys(DATA_DIR);
      res.json({ publicKey: keys.publicKey });
    } catch (err) {
      next(err);
    }
  });

  // Token-gated Web Push subscription for an active order (fires even when customer leaves browser)
  app.post(
    '/api/orders/:id/push-subscribe',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const trackingToken =
          typeof req.body?.trackingToken === 'string' ? req.body.trackingToken.trim() : '';
        if (!trackingToken) {
          res.status(401).json({ error: 'MISSING_TOKEN' });
          return;
        }
        const subscription = sanitizePushSubscription(req.body?.subscription);
        if (!subscription) {
          res.status(400).json({ error: 'INVALID_PUSH_SUBSCRIPTION' });
          return;
        }

        const ordersStore = await loadOrdersStore();
        const found = ordersStore.orders.find((o) => o.id === req.params.id);
        if (!found || !safeEqualString(trackingToken, found.trackingToken)) {
          res.status(404).json({ error: 'ORDER_NOT_FOUND' });
          return;
        }

        const existing = Array.isArray(found.pushSubscriptions) ? found.pushSubscriptions : [];
        const deduped = existing.filter((s) => s.endpoint !== subscription.endpoint);
        found.pushSubscriptions = [...deduped.slice(-2), subscription];
        await persistOrdersStore(ordersStore);

        res.json({ ok: true, subscribed: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // ==========================================================================
  // Protected Admin Incoming Orders API Routes
  // ==========================================================================

  app.get(
    '/api/admin/orders',
    requireAdmin,
    async (_req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const ordersStore = await loadOrdersStore();
        const orders = ordersStore.orders.map(toPublicOrder);
        const auditLog = buildMergedAuditLog(ordersStore);
        const activeCount = orders.filter(
          (o) => o.status === 'new' || o.status === 'preparing' || o.status === 'ready'
        ).length;
        const newCount = orders.filter((o) => o.status === 'new').length;
        const ephemeralStorage = Boolean(process.env.VERCEL === '1' && !isRemoteStoreConfigured());
        res.json({ orders, auditLog, activeCount, newCount, ephemeralStorage });
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin-only Cashier Manual Order Creation (isolated from device loyalty cookies)
  app.post(
    '/api/admin/orders/manual',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const enteredName = clampString(req.body?.customerName, 60);
        const rawCustomerPhone = clampString(req.body?.customerPhone, 30);
        const notes = clampString(req.body?.notes, 250);
        const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
        const rawPaymentMethod = typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod : 'card';
        const rawPaymentStatus = typeof req.body?.paymentStatus === 'string' ? req.body.paymentStatus : 'paid';

        if (rawPaymentMethod !== 'cash' && rawPaymentMethod !== 'card') {
          res.status(400).json({ error: 'INVALID_PAYMENT_METHOD' });
          return;
        }
        if (rawPaymentStatus !== 'paid' && rawPaymentStatus !== 'on_pickup') {
          res.status(400).json({ error: 'INVALID_PAYMENT_STATUS' });
          return;
        }

        const paymentMethod: OrderPaymentMethod = rawPaymentMethod;
        const paymentStatus: OrderPaymentStatus = rawPaymentStatus;

        let customerPhone = '';
        if (rawCustomerPhone) {
          const normalized = normalizeSaudiMobile05(rawCustomerPhone);
          if (!normalized) {
            res.status(400).json({ error: 'INVALID_SAUDI_PHONE' });
            return;
          }
          customerPhone = normalized;
        }

        if (rawItems.length === 0 || rawItems.length > 30) {
          res.status(400).json({ error: 'INVALID_ITEMS' });
          return;
        }

        const menuStore = await loadMenuStore();
        const publishedProducts = menuStore.publishedProducts.filter(
          (p) => p.visible && p.isApproved && p.available
        );
        const publishedModifiers = menuStore.publishedModifiers.filter(
          (m) => m.active && m.isApproved
        );
        const defaultToppingPrice = menuStore.settings.defaultToppingPrice ?? 3;
        const activePromoBoard = menuStore.settings.promoBoard;
        const activeLaunchPct = getActiveLaunchDiscountPercent(activePromoBoard);

        const lineResult = buildValidatedOrderLines(
          rawItems,
          publishedProducts,
          publishedModifiers,
          defaultToppingPrice,
          activePromoBoard
        );
        if (lineResult.error) {
          res.status(400).json({ error: lineResult.error });
          return;
        }
        const validatedLines = lineResult.lines;

        const subtotalBeforeDiscount = roundSar(
          validatedLines.reduce((sum, line) => sum + (line.originalLineTotal ?? line.lineTotal), 0)
        );
        let totalAmount = roundSar(
          validatedLines.reduce((sum, line) => sum + line.lineTotal, 0)
        );
        const launchDiscountAmount = roundSar(Math.max(0, subtotalBeforeDiscount - totalAmount));

        // Face-to-face Cashier Loyalty Integration — driven strictly by entered customerPhone (never device cookie)
        const wantsRedeemFreeCup = req.body?.redeemFreeSignatureCup === true;
        const signatureLines = validatedLines.filter(
          (line) => line.kind === 'product' && line.itemId === LOYALTY_SIGNATURE_PRODUCT_ID
        );
        const totalSignatureCups = signatureLines.reduce((sum, line) => sum + line.quantity, 0);

        let loyaltyRedeemedFreeCups = 0;
        let loyaltyDiscountAmount = 0;
        let loyaltyMember = null;
        let loyaltyMemberCreated = false;
        let resolvedCustomerName = enteredName;

        if (wantsRedeemFreeCup && !customerPhone) {
          res.status(400).json({ error: 'CUSTOMER_PHONE_REQUIRED' });
          return;
        }

        if (customerPhone) {
          const ensured = await ensureLoyaltyMemberForCashier(
            DATA_DIR,
            customerPhone,
            enteredName || undefined
          );
          loyaltyMember = ensured.member;
          loyaltyMemberCreated = ensured.created;

          if (!resolvedCustomerName && ensured.member.name && ensured.member.name.trim()) {
            resolvedCustomerName = ensured.member.name.trim();
          }

          if (wantsRedeemFreeCup) {
            if (totalSignatureCups < 1) {
              res.status(400).json({ error: 'LOYALTY_SIGNATURE_CUP_REQUIRED' });
              return;
            }
            const redeemedMember = await redeemOneFreeSignatureCup(
              DATA_DIR,
              customerPhone,
              resolvedCustomerName || undefined
            );
            if (!redeemedMember) {
              res.status(400).json({ error: 'NO_FREE_CUP_AVAILABLE' });
              return;
            }

            const sigProduct = publishedProducts.find((p) => p.id === LOYALTY_SIGNATURE_PRODUCT_ID);
            const effectiveSigPrice = resolveItemPricing(sigProduct?.price ?? 30, activePromoBoard, {
              isSignatureCup: true,
            }).finalPrice;
            const firstSigLine = signatureLines[0];
            loyaltyDiscountAmount = roundSar(
              Math.min(effectiveSigPrice, firstSigLine.unitPrice, totalAmount)
            );
            loyaltyRedeemedFreeCups = 1;
            totalAmount = roundSar(Math.max(0, totalAmount - loyaltyDiscountAmount));
            loyaltyMember = redeemedMember;
          }
        }

        const finalCustomerName = resolvedCustomerName || 'عميل كاشير';
        const paidSignatureCups = Math.max(0, totalSignatureCups - loyaltyRedeemedFreeCups);

        const now = new Date().toISOString();
        const ordersStore = await loadOrdersStore();
        const orderNumber = ordersStore.nextOrderNumber;
        ordersStore.nextOrderNumber = orderNumber + 1;

        const trackingToken = crypto.randomBytes(16).toString('hex');
        const record: StoredOrderRecord = {
          id: generateSafeId('ord'),
          orderNumber,
          orderSource: 'cashier',
          paymentMethod,
          paymentStatus,
          customerName: finalCustomerName,
          customerPhone,
          notes,
          items: validatedLines,
          ...(launchDiscountAmount > 0 && activeLaunchPct > 0
            ? {
                subtotalBeforeDiscount,
                launchDiscountPercent: activeLaunchPct,
                launchDiscountAmount,
                launchCampaignLabelAr: LAUNCH_CAMPAIGN_LABEL.ar,
                launchCampaignLabelEn: LAUNCH_CAMPAIGN_LABEL.en,
              }
            : {}),
          totalAmount,
          currency: 'SAR',
          status: 'new',
          createdAt: now,
          updatedAt: now,
          trackingToken,
          ...(customerPhone
            ? {
                loyaltyMemberPhone: customerPhone,
                loyaltyPendingStamps: paidSignatureCups,
                loyaltyStampsCredited: false,
                ...(loyaltyRedeemedFreeCups > 0
                  ? {
                      loyaltyRedeemedFreeCups,
                      loyaltyDiscountAmount,
                      loyaltyFreeCupRefunded: false,
                    }
                  : {}),
              }
            : {}),
        };

        ordersStore.orders.unshift(record);
        await persistOrdersStore(ordersStore);

        res.status(201).json({
          order: toPublicOrder(record),
          loyaltyMember,
          loyaltyMemberCreated,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.patch(
    '/api/admin/orders/:id/status',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const nextStatus =
          typeof req.body?.status === 'string' ? (req.body.status as OrderStatus) : null;
        if (!nextStatus || !VALID_ORDER_STATUSES.has(nextStatus)) {
          res.status(400).json({ error: 'INVALID_STATUS' });
          return;
        }
        const ordersStore = await loadOrdersStore();
        const target = ordersStore.orders.find((o) => o.id === req.params.id);
        if (!target) {
          res.status(404).json({ error: 'ORDER_NOT_FOUND' });
          return;
        }
        const prevStatus = target.status;
        if (prevStatus === 'completed' && nextStatus === 'cancelled') {
          res.status(400).json({ error: 'CANNOT_CANCEL_COMPLETED' });
          return;
        }

        const nowIso = new Date().toISOString();
        let auditEvent: OrderAuditEvent | null = null;

        if (nextStatus === 'cancelled') {
          const rawReasonCode =
            typeof req.body?.cancellationReasonCode === 'string'
              ? (req.body.cancellationReasonCode.trim() as CancellationReasonCode)
              : 'other';
          if (!VALID_CANCELLATION_REASON_CODES.has(rawReasonCode)) {
            res.status(400).json({ error: 'INVALID_CANCELLATION_REASON' });
            return;
          }
          const reasonText = clampString(req.body?.cancellationReason, 200);
          if (!reasonText) {
            res.status(400).json({ error: 'CANCELLATION_REASON_REQUIRED' });
            return;
          }
          const actor = req.adminUser?.username || 'ADMIN';
          target.cancellation = {
            reasonCode: rawReasonCode,
            reasonText,
            cancelledAt: nowIso,
            cancelledBy: actor,
          };

          if (prevStatus !== 'cancelled') {
            auditEvent = {
              id: generateSafeId('aud_can'),
              type: 'cancellation',
              orderId: target.id,
              orderNumber: target.orderNumber,
              customerName: target.customerName,
              orderTotal: target.totalAmount,
              reasonCode: rawReasonCode,
              reasonText,
              performedAt: nowIso,
              performedBy: actor,
            };
            ordersStore.auditLog = [auditEvent, ...(ordersStore.auditLog ?? [])];
          }
        }

        target.status = nextStatus;
        target.updatedAt = nowIso;

        let pushSent = 0;
        if (
          nextStatus === 'ready' &&
          prevStatus !== 'ready' &&
          Array.isArray(target.pushSubscriptions) &&
          target.pushSubscriptions.length > 0
        ) {
          try {
            const result = await dispatchOrderReadyPush(
              DATA_DIR,
              {
                id: target.id,
                orderNumber: target.orderNumber,
                customerName: target.customerName,
              },
              target.pushSubscriptions
            );
            pushSent = result.sent;
            if (result.expiredEndpoints.length > 0) {
              const expiredSet = new Set(result.expiredEndpoints);
              target.pushSubscriptions = target.pushSubscriptions.filter(
                (s) => !expiredSet.has(s.endpoint)
              );
            }
          } catch (pushErr) {
            console.error(
              'Web push dispatch failed:',
              pushErr instanceof Error ? pushErr.message : 'Unknown error'
            );
          }
        }

        // Loyalty Stamp Crediting (only on cashier delivery) & Free Cup Refund (on cancellation)
        if (
          nextStatus === 'completed' &&
          target.loyaltyMemberPhone &&
          !target.loyaltyStampsCredited &&
          (target.loyaltyPendingStamps ?? 0) > 0
        ) {
          try {
            await creditSignatureCupStamps(
              DATA_DIR,
              target.loyaltyMemberPhone,
              target.loyaltyPendingStamps ?? 0,
              target.customerName
            );
            target.loyaltyStampsCredited = true;
          } catch (loyaltyErr) {
            console.error(
              'Loyalty stamp credit failed:',
              loyaltyErr instanceof Error ? loyaltyErr.message : 'Unknown error'
            );
          }
        } else if (
          nextStatus === 'cancelled' &&
          target.loyaltyMemberPhone &&
          (target.loyaltyRedeemedFreeCups ?? 0) > 0 &&
          !target.loyaltyFreeCupRefunded
        ) {
          try {
            await refundFreeSignatureCup(
              DATA_DIR,
              target.loyaltyMemberPhone,
              target.loyaltyRedeemedFreeCups ?? 0
            );
            target.loyaltyFreeCupRefunded = true;
          } catch (refundErr) {
            console.error(
              'Loyalty free cup refund failed:',
              refundErr instanceof Error ? refundErr.message : 'Unknown error'
            );
          }
        }

        await persistOrdersStore(ordersStore);
        res.json({ order: toPublicOrder(target), pushSent, auditEvent });
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin-only Documented Refund Recording for Paid Orders (non-destructive; never deletes order)
  app.post(
    '/api/admin/orders/:id/refund',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const ordersStore = await loadOrdersStore();
        const target = ordersStore.orders.find((o) => o.id === req.params.id);
        if (!target) {
          res.status(404).json({ error: 'ORDER_NOT_FOUND' });
          return;
        }

        const isPaid = target.paymentStatus === 'paid' || target.status === 'completed';
        if (!isPaid) {
          res.status(400).json({ error: 'ORDER_NOT_PAID' });
          return;
        }

        const existingRefunds = Array.isArray(target.refunds) ? target.refunds : [];
        const alreadyRefunded = roundSar(
          existingRefunds.reduce((sum, r) => sum + (Number(r.amount) || 0), 0)
        );
        const remaining = roundSar(Math.max(0, target.totalAmount - alreadyRefunded));
        if (remaining <= 0) {
          res.status(400).json({ error: 'ORDER_ALREADY_FULLY_REFUNDED' });
          return;
        }

        const parsedAmount = Number(req.body?.amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          res.status(400).json({ error: 'INVALID_REFUND_AMOUNT' });
          return;
        }
        const amount = roundSar(parsedAmount);
        if (amount <= 0) {
          res.status(400).json({ error: 'INVALID_REFUND_AMOUNT' });
          return;
        }
        if (amount > remaining) {
          res.status(400).json({ error: 'REFUND_EXCEEDS_ORDER_TOTAL' });
          return;
        }

        const rawMethod = typeof req.body?.method === 'string' ? req.body.method.trim() : '';
        if (rawMethod !== 'cash' && rawMethod !== 'card') {
          res.status(400).json({ error: 'INVALID_REFUND_METHOD' });
          return;
        }
        const method: OrderPaymentMethod = rawMethod;

        const rawReasonCode =
          typeof req.body?.reasonCode === 'string'
            ? (req.body.reasonCode.trim() as RefundReasonCode)
            : 'other';
        if (!VALID_REFUND_REASON_CODES.has(rawReasonCode)) {
          res.status(400).json({ error: 'INVALID_REFUND_REASON' });
          return;
        }

        const reasonText = clampString(req.body?.reasonText ?? req.body?.reason, 200);
        if (!reasonText) {
          res.status(400).json({ error: 'REFUND_REASON_REQUIRED' });
          return;
        }

        const nowIso = new Date().toISOString();
        const actor = req.adminUser?.username || 'ADMIN';
        const refund: OrderRefundRecord = {
          id: generateSafeId('ref'),
          amount,
          method,
          reasonCode: rawReasonCode,
          reasonText,
          refundedAt: nowIso,
          refundedBy: actor,
        };

        target.refunds = [...existingRefunds, refund];
        target.refundedAmount = roundSar(alreadyRefunded + amount);
        target.updatedAt = nowIso;

        const auditEvent: OrderAuditEvent = {
          id: `aud_ref_${refund.id}`,
          type: 'refund',
          orderId: target.id,
          orderNumber: target.orderNumber,
          customerName: target.customerName,
          orderTotal: target.totalAmount,
          reasonCode: rawReasonCode,
          reasonText,
          performedAt: nowIso,
          performedBy: actor,
          refundAmount: amount,
          refundMethod: method,
        };
        ordersStore.auditLog = [auditEvent, ...(ordersStore.auditLog ?? [])];

        await persistOrdersStore(ordersStore);
        res.status(201).json({ order: toPublicOrder(target), refund, auditEvent });
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete(
    '/api/admin/orders/:id',
    requireAdmin,
    async (req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const ordersStore = await loadOrdersStore();
        const before = ordersStore.orders.length;
        ordersStore.orders = ordersStore.orders.filter((o) => o.id !== req.params.id);
        if (ordersStore.orders.length === before) {
          res.status(404).json({ error: 'ORDER_NOT_FOUND' });
          return;
        }
        await persistOrdersStore(ordersStore);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/orders/clear-completed',
    requireAdmin,
    async (_req: AuthedRequest, res: Response, next: NextFunction) => {
      try {
        const ordersStore = await loadOrdersStore();
        ordersStore.orders = ordersStore.orders.filter(
          (o) => o.status !== 'completed' && o.status !== 'cancelled'
        );
        await persistOrdersStore(ordersStore);
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  // Ensure unknown /api/* routes always return JSON (never fall through to HTML)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API_NOT_FOUND' });
  });

  // Safe JSON error handler for API requests
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      console.error('API error:', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({ error: 'SERVER_ERROR' });
      return;
    }
    next(err);
  });

  return app;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LoyaltyConfigStatus, LoyaltyMemberProfile } from '../src/types/menu.ts';
import {
  isRemoteStoreConfigured,
  remoteStoreGetJson,
  remoteStoreSetJson,
} from './remoteStore.ts';

export const LOYALTY_STAMPS_REQUIRED = 5;
export const LOYALTY_SIGNATURE_PRODUCT_ID = 'prod_signature';

const TAWKED_API_BASE = 'https://tawked.com/v1/verify';
const LOYALTY_KV_KEY = 'geesha_bite_loyalty_v1';
const PENDING_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PHONE_COOLDOWN_MS = 60 * 1000; // 60 seconds between SMS sends per number
const PHONE_DAILY_LIMIT = 5; // Max 5 OTP SMS per phone per 24h to protect owner's balance
const DAY_MS = 24 * 60 * 60 * 1000;

interface PendingVerificationRecord {
  id: string;
  phone: string;
  createdAt: number;
  expiresAt: number;
  consumed?: boolean;
}

interface PhoneSmsThrottle {
  lastSentAt: number;
  dailyCount: number;
  dayWindowStart: number;
}

interface LoyaltyStoreData {
  members: Record<string, LoyaltyMemberProfile>;
  pendingVerifications: Record<string, PendingVerificationRecord>;
  phoneThrottles: Record<string, PhoneSmsThrottle>;
}

const DEFAULT_STORE: LoyaltyStoreData = {
  members: {},
  pendingVerifications: {},
  phoneThrottles: {},
};

let cachedStore: LoyaltyStoreData | null = null;

function resolveStorePath(dataDir: string): string {
  const resolved = path.resolve(dataDir, 'loyalty-store.json');
  if (!resolved.startsWith(path.resolve(dataDir) + path.sep)) {
    throw new Error('INVALID_LOYALTY_DATA_PATH');
  }
  return resolved;
}

function writeJsonAtomic(dataDir: string, filePath: string, data: unknown): void {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(dataDir) + path.sep)) {
    throw new Error('INVALID_LOYALTY_DATA_PATH');
  }
  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, resolved);
}

function normalizeStore(raw: Partial<LoyaltyStoreData> | null | undefined): LoyaltyStoreData {
  const now = Date.now();
  const members: Record<string, LoyaltyMemberProfile> =
    raw && raw.members && typeof raw.members === 'object' ? { ...raw.members } : {};

  // Prune expired pending verification records
  const pendingVerifications: Record<string, PendingVerificationRecord> = {};
  if (raw && raw.pendingVerifications && typeof raw.pendingVerifications === 'object') {
    for (const [id, rec] of Object.entries(raw.pendingVerifications)) {
      if (rec && typeof rec.phone === 'string' && typeof rec.expiresAt === 'number' && rec.expiresAt > now) {
        pendingVerifications[id] = rec;
      }
    }
  }

  // Prune stale throttle windows (> 48 hours old)
  const phoneThrottles: Record<string, PhoneSmsThrottle> = {};
  if (raw && raw.phoneThrottles && typeof raw.phoneThrottles === 'object') {
    for (const [phone, t] of Object.entries(raw.phoneThrottles)) {
      if (t && typeof t.lastSentAt === 'number' && now - t.lastSentAt < DAY_MS * 2) {
        phoneThrottles[phone] = t;
      }
    }
  }

  return { members, pendingVerifications, phoneThrottles };
}

async function loadLoyaltyStore(dataDir: string): Promise<LoyaltyStoreData> {
  if (isRemoteStoreConfigured()) {
    try {
      const remote = await remoteStoreGetJson<Partial<LoyaltyStoreData>>(LOYALTY_KV_KEY);
      if (remote) {
        cachedStore = normalizeStore(remote);
        return cachedStore;
      }
    } catch {
      // Fall back to disk / memory cache if remote KV transiently fails
    }
  }

  const filePath = resolveStorePath(dataDir);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LoyaltyStoreData>;
      cachedStore = normalizeStore(parsed);
      return cachedStore;
    }
  } catch {
    // Ignore corrupt disk cache
  }

  if (cachedStore) {
    return normalizeStore(cachedStore);
  }
  return normalizeStore(DEFAULT_STORE);
}

async function persistLoyaltyStore(dataDir: string, store: LoyaltyStoreData): Promise<void> {
  const cleaned = normalizeStore(store);
  cachedStore = cleaned;
  try {
    const filePath = resolveStorePath(dataDir);
    writeJsonAtomic(dataDir, filePath, cleaned);
  } catch {
    // Ignore read-only local disk errors on serverless when remote store is active
  }
  if (isRemoteStoreConfigured()) {
    await remoteStoreSetJson(LOYALTY_KV_KEY, cleaned);
  }
}

export function normalizeSaudiMobile05(rawInput: string): string | null {
  const digits = rawInput
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-().+]/g, '');

  if (!digits) return null;

  let normalized = digits;
  if (normalized.startsWith('00966') && normalized.length === 14) {
    normalized = `0${normalized.slice(5)}`;
  } else if (normalized.startsWith('966') && normalized.length === 12) {
    normalized = `0${normalized.slice(3)}`;
  } else if (normalized.length === 9 && normalized.startsWith('5')) {
    normalized = `0${normalized}`;
  }

  return /^05\d{8}$/.test(normalized) ? normalized : null;
}

export function toSaudiE164(phone05: string): string {
  return `+966${phone05.slice(1)}`;
}

export function getTawkedApiKey(): string {
  return (process.env.TAWKED_API_KEY || '').trim();
}

export function getTawkedConfigStatus(): LoyaltyConfigStatus {
  const key = getTawkedApiKey();
  if (!key) {
    return { configured: false, mode: 'unconfigured' };
  }
  if (key.startsWith('tk_test_')) {
    return { configured: true, mode: 'test' };
  }
  return { configured: true, mode: 'live' };
}

function extractErrorCode(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const obj = payload as Record<string, unknown>;
  const errObj = obj.error && typeof obj.error === 'object' ? (obj.error as Record<string, unknown>) : null;
  const candidates = [
    obj.code,
    obj.error,
    errObj?.code,
    errObj?.message,
    obj.message,
    obj.detail,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      return c.trim();
    }
  }
  return '';
}

export class LoyaltyApiError extends Error {
  statusCode: number;
  code: string;
  retryAfterSec?: number;

  constructor(code: string, statusCode = 400, retryAfterSec?: number) {
    super(code);
    this.code = code;
    this.statusCode = statusCode;
    this.retryAfterSec = retryAfterSec;
  }
}

export async function startTawkedOtp(
  dataDir: string,
  rawPhone: string,
  lang: 'ar' | 'en'
): Promise<{
  verificationId: string;
  phone: string;
  cooldownSec: number;
  mode: 'live' | 'test';
}> {
  const apiKey = getTawkedApiKey();
  if (!apiKey) {
    throw new LoyaltyApiError('TAWKED_NOT_CONFIGURED', 503);
  }

  const phone05 = normalizeSaudiMobile05(rawPhone);
  if (!phone05) {
    throw new LoyaltyApiError('INVALID_SAUDI_PHONE', 400);
  }

  const store = await loadLoyaltyStore(dataDir);
  const now = Date.now();
  const throttle = store.phoneThrottles[phone05];
  if (throttle) {
    const elapsedSinceLast = now - throttle.lastSentAt;
    if (elapsedSinceLast < PHONE_COOLDOWN_MS) {
      const retryAfterSec = Math.max(1, Math.ceil((PHONE_COOLDOWN_MS - elapsedSinceLast) / 1000));
      throw new LoyaltyApiError('OTP_COOLDOWN', 429, retryAfterSec);
    }
    const withinDay = now - throttle.dayWindowStart < DAY_MS;
    if (withinDay && throttle.dailyCount >= PHONE_DAILY_LIMIT) {
      throw new LoyaltyApiError('OTP_DAILY_LIMIT', 429);
    }
  }

  const e164 = toSaudiE164(phone05);
  const idempotencyKey = `gb_${crypto.randomBytes(12).toString('hex')}`;

  let response: globalThis.Response;
  try {
    response = await fetch(`${TAWKED_API_BASE}/start`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        to: e164,
        channel: 'sms',
        lang: lang === 'en' ? 'en' : 'ar',
        reference: `geesha_loyalty_${phone05.slice(-4)}`,
      }),
    });
  } catch {
    throw new LoyaltyApiError('TAWKED_NETWORK_ERROR', 502);
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const rawErr = extractErrorCode(payload).toLowerCase();
    if (response.status === 401 || response.status === 403) {
      if (rawErr.includes('test') || rawErr.includes('allowed') || rawErr.includes('number')) {
        throw new LoyaltyApiError('TAWKED_TEST_NUMBER_RESTRICTED', 403);
      }
      throw new LoyaltyApiError('TAWKED_AUTH_FAILED', 502);
    }
    if (response.status === 402 || rawErr.includes('balance') || rawErr.includes('insufficient')) {
      throw new LoyaltyApiError('TAWKED_INSUFFICIENT_BALANCE', 503);
    }
    if (response.status === 429) {
      throw new LoyaltyApiError('OTP_COOLDOWN', 429, 60);
    }
    if (rawErr.includes('test') && (rawErr.includes('phone') || rawErr.includes('number') || rawErr.includes('to'))) {
      throw new LoyaltyApiError('TAWKED_TEST_NUMBER_RESTRICTED', 400);
    }
    throw new LoyaltyApiError('TAWKED_SEND_FAILED', 502);
  }

  const dataObj =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : null;
  const verifyObj =
    payload.verification && typeof payload.verification === 'object'
      ? (payload.verification as Record<string, unknown>)
      : null;

  const verificationId = String(
    payload.id || dataObj?.id || verifyObj?.id || ''
  ).trim();

  if (!verificationId) {
    throw new LoyaltyApiError('TAWKED_INVALID_RESPONSE', 502);
  }

  // Record pending verification bound to this exact phone number
  store.pendingVerifications[verificationId] = {
    id: verificationId,
    phone: phone05,
    createdAt: now,
    expiresAt: now + PENDING_OTP_TTL_MS,
    consumed: false,
  };

  // Update per-phone throttle
  const prevWithinDay = throttle && now - throttle.dayWindowStart < DAY_MS;
  store.phoneThrottles[phone05] = {
    lastSentAt: now,
    dayWindowStart: prevWithinDay ? throttle.dayWindowStart : now,
    dailyCount: prevWithinDay ? throttle.dailyCount + 1 : 1,
  };

  await persistLoyaltyStore(dataDir, store);

  return {
    verificationId,
    phone: phone05,
    cooldownSec: Math.floor(PHONE_COOLDOWN_MS / 1000),
    mode: apiKey.startsWith('tk_test_') ? 'test' : 'live',
  };
}

export async function verifyTawkedOtpAndLogin(
  dataDir: string,
  verificationId: string,
  rawCode: string,
  rawName?: string
): Promise<LoyaltyMemberProfile> {
  const apiKey = getTawkedApiKey();
  if (!apiKey) {
    throw new LoyaltyApiError('TAWKED_NOT_CONFIGURED', 503);
  }

  const cleanId = verificationId.trim();
  const cleanCode = rawCode
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, '');

  if (!cleanId || cleanId.length > 128) {
    throw new LoyaltyApiError('INVALID_VERIFICATION_SESSION', 400);
  }
  if (!/^\d{4,8}$/.test(cleanCode)) {
    throw new LoyaltyApiError('INVALID_OTP_CODE', 400);
  }

  const store = await loadLoyaltyStore(dataDir);
  const pending = store.pendingVerifications[cleanId];
  if (!pending || pending.consumed || pending.expiresAt <= Date.now()) {
    throw new LoyaltyApiError('VERIFICATION_EXPIRED', 400);
  }

  let response: globalThis.Response;
  try {
    response = await fetch(`${TAWKED_API_BASE}/check`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: cleanId,
        code: cleanCode,
      }),
    });
  } catch {
    throw new LoyaltyApiError('TAWKED_NETWORK_ERROR', 502);
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const dataObj =
    payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : null;

  const statusVal = String(payload.status || dataObj?.status || '').toLowerCase();
  const verifiedFlag =
    payload.verified === true ||
    dataObj?.verified === true ||
    statusVal === 'verified' ||
    statusVal === 'approved';

  if (!response.ok || !verifiedFlag) {
    const rawErr = extractErrorCode(payload).toLowerCase();
    if (rawErr.includes('expired')) {
      throw new LoyaltyApiError('VERIFICATION_EXPIRED', 400);
    }
    if (rawErr.includes('attempt') || rawErr.includes('max') || response.status === 429) {
      throw new LoyaltyApiError('TOO_MANY_OTP_ATTEMPTS', 429);
    }
    throw new LoyaltyApiError('INCORRECT_OTP_CODE', 400);
  }

  // Mark pending verification as consumed so it can never be replayed
  pending.consumed = true;
  delete store.pendingVerifications[cleanId];

  const nowIso = new Date().toISOString();
  const cleanName = (rawName || '').trim().slice(0, 60);
  const existing = store.members[pending.phone];

  const member: LoyaltyMemberProfile = existing
    ? {
        ...existing,
        name: cleanName || existing.name,
        stampsRequired: LOYALTY_STAMPS_REQUIRED,
        updatedAt: nowIso,
      }
    : {
        phone: pending.phone,
        name: cleanName,
        stamps: 0,
        stampsRequired: LOYALTY_STAMPS_REQUIRED,
        freeCupsAvailable: 0,
        totalSignatureCupsEarned: 0,
        totalFreeCupsRedeemed: 0,
        joinedAt: nowIso,
        updatedAt: nowIso,
      };

  store.members[pending.phone] = member;
  await persistLoyaltyStore(dataDir, store);
  return member;
}

export async function getLoyaltyMemberByPhone(
  dataDir: string,
  phone05: string
): Promise<LoyaltyMemberProfile | null> {
  const store = await loadLoyaltyStore(dataDir);
  const member = store.members[phone05];
  if (!member) return null;
  return {
    ...member,
    stampsRequired: LOYALTY_STAMPS_REQUIRED,
  };
}

/**
 * Ensures a loyalty member record exists for a walk-in cashier order without SMS OTP.
 * If the member already exists, keeps their existing name unless empty and a non-empty name is provided.
 */
export async function ensureLoyaltyMemberForCashier(
  dataDir: string,
  phone05: string,
  rawName?: string
): Promise<{ member: LoyaltyMemberProfile; created: boolean }> {
  const store = await loadLoyaltyStore(dataDir);
  const nowIso = new Date().toISOString();
  const cleanName = (rawName || '').trim().slice(0, 60);
  const existing = store.members[phone05];

  if (existing) {
    let changed = false;
    if (cleanName && (!existing.name || !existing.name.trim())) {
      existing.name = cleanName;
      existing.updatedAt = nowIso;
      changed = true;
    }
    if (changed) {
      await persistLoyaltyStore(dataDir, store);
    }
    return {
      member: { ...existing, stampsRequired: LOYALTY_STAMPS_REQUIRED },
      created: false,
    };
  }

  const createdMember: LoyaltyMemberProfile = {
    phone: phone05,
    name: cleanName,
    stamps: 0,
    stampsRequired: LOYALTY_STAMPS_REQUIRED,
    freeCupsAvailable: 0,
    totalSignatureCupsEarned: 0,
    totalFreeCupsRedeemed: 0,
    joinedAt: nowIso,
    updatedAt: nowIso,
  };

  store.members[phone05] = createdMember;
  await persistLoyaltyStore(dataDir, store);
  return { member: createdMember, created: true };
}

export async function updateLoyaltyMemberProfileName(
  dataDir: string,
  phone05: string,
  name: string,
  onlyIfEmpty = false
): Promise<LoyaltyMemberProfile | null> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) return getLoyaltyMemberByPhone(dataDir, phone05);
  const store = await loadLoyaltyStore(dataDir);
  const member = store.members[phone05];
  if (!member) return null;
  if (onlyIfEmpty && member.name && member.name.trim().length > 0) {
    return { ...member, stampsRequired: LOYALTY_STAMPS_REQUIRED };
  }
  member.name = cleanName;
  member.updatedAt = new Date().toISOString();
  await persistLoyaltyStore(dataDir, store);
  return { ...member, stampsRequired: LOYALTY_STAMPS_REQUIRED };
}

export async function redeemOneFreeSignatureCup(
  dataDir: string,
  phone05: string,
  customerName?: string
): Promise<LoyaltyMemberProfile | null> {
  const store = await loadLoyaltyStore(dataDir);
  const member = store.members[phone05];
  if (!member || member.freeCupsAvailable < 1) {
    return null;
  }
  member.freeCupsAvailable -= 1;
  member.totalFreeCupsRedeemed += 1;
  if (customerName && customerName.trim() && !member.name) {
    member.name = customerName.trim().slice(0, 60);
  }
  member.updatedAt = new Date().toISOString();
  await persistLoyaltyStore(dataDir, store);
  return { ...member, stampsRequired: LOYALTY_STAMPS_REQUIRED };
}

export async function refundFreeSignatureCup(
  dataDir: string,
  phone05: string,
  count: number
): Promise<LoyaltyMemberProfile | null> {
  if (count <= 0) return getLoyaltyMemberByPhone(dataDir, phone05);
  const store = await loadLoyaltyStore(dataDir);
  const member = store.members[phone05];
  if (!member) return null;
  member.freeCupsAvailable += count;
  member.totalFreeCupsRedeemed = Math.max(0, member.totalFreeCupsRedeemed - count);
  member.updatedAt = new Date().toISOString();
  await persistLoyaltyStore(dataDir, store);
  return { ...member, stampsRequired: LOYALTY_STAMPS_REQUIRED };
}

/**
 * Credits paid Signature Cup (كوب قيشا) stamps to a loyalty member.
 * Every 5 paid Signature Cups automatically unlocks 1 free Signature Cup (6th free).
 */
export async function creditSignatureCupStamps(
  dataDir: string,
  phone05: string,
  paidSignatureCups: number,
  customerName?: string
): Promise<LoyaltyMemberProfile | null> {
  if (paidSignatureCups <= 0) return getLoyaltyMemberByPhone(dataDir, phone05);
  const store = await loadLoyaltyStore(dataDir);
  const nowIso = new Date().toISOString();
  const existing = store.members[phone05];
  if (!existing) {
    return null;
  }

  const combined = existing.stamps + paidSignatureCups;
  const newlyEarnedFree = Math.floor(combined / LOYALTY_STAMPS_REQUIRED);
  existing.stamps = combined % LOYALTY_STAMPS_REQUIRED;
  existing.freeCupsAvailable += newlyEarnedFree;
  existing.totalSignatureCupsEarned += paidSignatureCups;
  if (customerName && customerName.trim() && !existing.name) {
    existing.name = customerName.trim().slice(0, 60);
  }
  existing.updatedAt = nowIso;

  await persistLoyaltyStore(dataDir, store);
  return { ...existing, stampsRequired: LOYALTY_STAMPS_REQUIRED };
}

export async function listLoyaltyMembersForAdmin(dataDir: string): Promise<{
  config: LoyaltyConfigStatus;
  stampsRequired: number;
  totalMembers: number;
  totalStampsIssued: number;
  totalFreeCupsAvailable: number;
  totalFreeCupsRedeemed: number;
  members: LoyaltyMemberProfile[];
}> {
  const store = await loadLoyaltyStore(dataDir);
  const members = Object.values(store.members)
    .map((m) => ({ ...m, stampsRequired: LOYALTY_STAMPS_REQUIRED }))
    .sort((a, b) => Date.parse(b.updatedAt || b.joinedAt) - Date.parse(a.updatedAt || a.joinedAt));

  return {
    config: getTawkedConfigStatus(),
    stampsRequired: LOYALTY_STAMPS_REQUIRED,
    totalMembers: members.length,
    totalStampsIssued: members.reduce((sum, m) => sum + m.totalSignatureCupsEarned, 0),
    totalFreeCupsAvailable: members.reduce((sum, m) => sum + m.freeCupsAvailable, 0),
    totalFreeCupsRedeemed: members.reduce((sum, m) => sum + m.totalFreeCupsRedeemed, 0),
    members,
  };
}

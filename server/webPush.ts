import fs from 'node:fs';
import path from 'node:path';
import * as webpushNs from 'web-push';
import {
  isRemoteStoreConfigured,
  remoteStoreGetJson,
  remoteStoreSetJson,
} from './remoteStore.ts';

const webpush = (
  typeof (webpushNs as unknown as { generateVAPIDKeys?: unknown }).generateVAPIDKeys === 'function'
    ? webpushNs
    : (webpushNs as unknown as { default: typeof webpushNs }).default
) as typeof webpushNs;

export interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  createdAt: string;
}

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
  createdAt: string;
}

const VAPID_KV_KEY = 'geesha:vapid_keys_v1';
const DEFAULT_VAPID_SUBJECT = 'mailto:orders@geesha.vercel.app';

let cachedVapidKeys: StoredVapidKeys | null = null;
let configuredPublicKey = '';

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  // Reject IPv4 private/loopback/link-local ranges
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lower)) {
    return true;
  }
  return false;
}

export function sanitizePushSubscription(input: unknown): StoredPushSubscription | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : '';
  if (!endpoint || endpoint.length > 2048) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:' || isBlockedHost(parsedUrl.hostname)) {
    return null;
  }

  const keysObj = raw.keys;
  if (!keysObj || typeof keysObj !== 'object') return null;
  const rawKeys = keysObj as Record<string, unknown>;
  const p256dh = typeof rawKeys.p256dh === 'string' ? rawKeys.p256dh.trim() : '';
  const auth = typeof rawKeys.auth === 'string' ? rawKeys.auth.trim() : '';

  if (p256dh.length < 20 || p256dh.length > 256 || auth.length < 10 || auth.length > 128) {
    return null;
  }

  return {
    endpoint,
    expirationTime: typeof raw.expirationTime === 'number' ? raw.expirationTime : null,
    keys: { p256dh, auth },
    createdAt: new Date().toISOString(),
  };
}

export async function getOrCreateVapidKeys(dataDir: string): Promise<StoredVapidKeys> {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPublic && envPrivate) {
    const envKeys: StoredVapidKeys = {
      publicKey: envPublic,
      privateKey: envPrivate,
      createdAt: new Date().toISOString(),
    };
    applyVapidConfig(envKeys);
    return envKeys;
  }

  if (cachedVapidKeys) {
    applyVapidConfig(cachedVapidKeys);
    return cachedVapidKeys;
  }

  if (isRemoteStoreConfigured()) {
    try {
      const remote = await remoteStoreGetJson<Partial<StoredVapidKeys>>(VAPID_KV_KEY);
      if (remote && typeof remote.publicKey === 'string' && typeof remote.privateKey === 'string') {
        cachedVapidKeys = {
          publicKey: remote.publicKey,
          privateKey: remote.privateKey,
          createdAt: remote.createdAt || new Date().toISOString(),
        };
        applyVapidConfig(cachedVapidKeys);
        return cachedVapidKeys;
      }
    } catch {
      // Continue to local disk fallback / auto-generation
    }
  }

  const localPath = path.resolve(dataDir, 'vapid-keys.json');
  try {
    if (fs.existsSync(localPath)) {
      const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8')) as Partial<StoredVapidKeys>;
      if (typeof parsed.publicKey === 'string' && typeof parsed.privateKey === 'string') {
        cachedVapidKeys = {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          createdAt: parsed.createdAt || new Date().toISOString(),
        };
        applyVapidConfig(cachedVapidKeys);
        return cachedVapidKeys;
      }
    }
  } catch {
    // Regenerate below
  }

  const generated = webpush.generateVAPIDKeys();
  const fresh: StoredVapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    createdAt: new Date().toISOString(),
  };
  cachedVapidKeys = fresh;
  applyVapidConfig(fresh);

  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${localPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(fresh, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, localPath);
  } catch {
    // Ignore read-only filesystem on Vercel
  }

  if (isRemoteStoreConfigured()) {
    try {
      await remoteStoreSetJson(VAPID_KV_KEY, fresh);
    } catch {
      // Ignore transient KV write error
    }
  }

  return fresh;
}

function applyVapidConfig(keys: StoredVapidKeys): void {
  if (configuredPublicKey === keys.publicKey) return;
  const subject = (process.env.VAPID_SUBJECT || '').trim() || DEFAULT_VAPID_SUBJECT;
  webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  configuredPublicKey = keys.publicKey;
}

export async function dispatchOrderReadyPush(
  dataDir: string,
  order: { id: string; orderNumber: number; customerName: string },
  subscriptions: StoredPushSubscription[]
): Promise<{ sent: number; expiredEndpoints: string[] }> {
  if (!subscriptions || subscriptions.length === 0) {
    return { sent: 0, expiredEndpoints: [] };
  }

  await getOrCreateVapidKeys(dataDir);

  const payload = JSON.stringify({
    title: `طلبك جاهز للاستلام! #${order.orderNumber} — قيشا بايتز`,
    body: `يا ${order.customerName}، تفضّل إلى شباك الاستلام الآن، طلبك جاهز وطازج.`,
    orderId: order.id,
    orderNumber: order.orderNumber,
    url: '/',
  });

  const expiredEndpoints: string[] = [];
  let sent = 0;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime ?? null,
            keys: sub.keys,
          },
          payload,
          { TTL: 3600, urgency: 'high' }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  return { sent, expiredEndpoints };
}

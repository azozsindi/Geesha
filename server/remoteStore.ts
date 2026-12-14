import Redis from 'ioredis';

interface RestKvConfig {
  kind: 'rest';
  url: string;
  token: string;
}

interface TcpRedisConfig {
  kind: 'redis';
  url: string;
}

export type RemoteStoreConfig = RestKvConfig | TcpRedisConfig;

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function validateRestPair(rawUrl: string, rawToken: string): RestKvConfig | null {
  const url = stripWrappingQuotes(rawUrl);
  const token = stripWrappingQuotes(rawToken);
  if (!url || !token) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || isBlockedHost(parsed.hostname)) {
      return null;
    }
    return { kind: 'rest', url: url.replace(/\/+$/, ''), token };
  } catch {
    return null;
  }
}

function validateRedisUrl(rawUrl: string): TcpRedisConfig | null {
  const url = stripWrappingQuotes(rawUrl);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (
      (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') ||
      isBlockedHost(parsed.hostname)
    ) {
      return null;
    }
    return { kind: 'redis', url };
  } catch {
    return null;
  }
}

/**
 * Returns ALL configured remote Redis/KV backends in priority order
 * (Upstash/Vercel KV REST pairs first, then direct TCP/TLS Redis URLs)
 * so if one transport fails on a serverless runtime, the next is tried automatically.
 */
export function resolveAllRemoteStoreConfigs(): RemoteStoreConfig[] {
  const configs: RemoteStoreConfig[] = [];
  const seen = new Set<string>();

  const pushUnique = (cfg: RemoteStoreConfig | null) => {
    if (!cfg) return;
    const key = `${cfg.kind}:${cfg.url}`;
    if (!seen.has(key)) {
      seen.add(key);
      configs.push(cfg);
    }
  };

  // 1. Standard Upstash / Vercel KV REST env vars
  const directRestPairs: [string, string][] = [
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
  ];
  for (const [urlKey, tokenKey] of directRestPairs) {
    pushUnique(validateRestPair(process.env[urlKey] || '', process.env[tokenKey] || ''));
  }

  // 2. Any custom-prefixed Vercel Storage REST env vars
  for (const [key, val] of Object.entries(process.env)) {
    if (!val) continue;
    if (key.endsWith('_REST_API_URL')) {
      const tokenKey = key.replace(/_REST_API_URL$/, '_REST_API_TOKEN');
      pushUnique(validateRestPair(val, process.env[tokenKey] || ''));
    } else if (key.endsWith('_REDIS_REST_URL')) {
      const tokenKey = key.replace(/_REDIS_REST_URL$/, '_REDIS_REST_TOKEN');
      pushUnique(validateRestPair(val, process.env[tokenKey] || ''));
    }
  }

  // 3. Direct TCP/TLS Redis URL (Vercel Marketplace Redis / Redis Cloud / Upstash REDIS_URL)
  const directRedisKeys = ['REDIS_URL', 'KV_URL', 'UPSTASH_REDIS_URL'];
  for (const key of directRedisKeys) {
    pushUnique(validateRedisUrl(process.env[key] || ''));
  }

  // 4. Any custom-prefixed Redis URL
  for (const [key, val] of Object.entries(process.env)) {
    if (!val) continue;
    if (key.endsWith('_REDIS_URL') || key.endsWith('_KV_URL')) {
      pushUnique(validateRedisUrl(val));
    }
  }

  return configs;
}

export function resolveRemoteStoreConfig(): RemoteStoreConfig | null {
  return resolveAllRemoteStoreConfigs()[0] ?? null;
}

export function isRemoteStoreConfigured(): boolean {
  return resolveAllRemoteStoreConfigs().length > 0;
}

let sharedRedisClient: Redis | null = null;
let sharedRedisUrl: string | null = null;

function getRedisClient(url: string): Redis {
  if (sharedRedisClient && sharedRedisUrl === url && sharedRedisClient.status !== 'end') {
    return sharedRedisClient;
  }
  sharedRedisUrl = url;
  sharedRedisClient = new Redis(url, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    commandTimeout: 5000,
    enableReadyCheck: false,
    lazyConnect: false,
    tls: url.startsWith('rediss://') ? {} : undefined,
  });
  sharedRedisClient.on('error', () => {
    // Prevent unhandled Redis client error events from crashing the process
  });
  return sharedRedisClient;
}

async function getJsonFromBackend<T>(cfg: RemoteStoreConfig, key: string): Promise<T | null> {
  if (cfg.kind === 'rest') {
    // Note: Do NOT pass `cache: 'no-store'` in server-side Node fetch — Node 18/20 undici throws on `cache`.
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['GET', key]),
    });
    if (!res.ok) {
      throw new Error(`KV_GET_HTTP_${res.status}`);
    }
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (body.error) {
      throw new Error(`KV_GET_ERR_${body.error}`);
    }
    if (body.result === null || body.result === undefined) {
      return null;
    }
    if (typeof body.result === 'string') {
      return JSON.parse(body.result) as T;
    }
    if (typeof body.result === 'object') {
      return body.result as T;
    }
    return null;
  }

  const client = getRedisClient(cfg.url);
  const raw = await client.get(key);
  if (!raw) return null;
  return JSON.parse(raw) as T;
}

async function setJsonToBackend(
  cfg: RemoteStoreConfig,
  key: string,
  serialized: string
): Promise<void> {
  if (cfg.kind === 'rest') {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['SET', key, serialized]),
    });
    if (!res.ok) {
      throw new Error(`KV_SET_HTTP_${res.status}`);
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (body.error) {
      throw new Error(`KV_SET_ERR_${body.error}`);
    }
    return;
  }

  const client = getRedisClient(cfg.url);
  await client.set(key, serialized);
}

export async function remoteStoreGetJson<T>(key: string): Promise<T | null> {
  const configs = resolveAllRemoteStoreConfigs();
  if (configs.length === 0) return null;

  let lastError: unknown = null;
  for (const cfg of configs) {
    try {
      return await getJsonFromBackend<T>(cfg, key);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('REMOTE_STORE_GET_FAILED');
}

export async function remoteStoreSetJson(key: string, value: unknown): Promise<void> {
  const configs = resolveAllRemoteStoreConfigs();
  if (configs.length === 0) return;

  const serialized = JSON.stringify(value);
  let lastError: unknown = null;
  for (const cfg of configs) {
    try {
      await setJsonToBackend(cfg, key, serialized);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('REMOTE_STORE_SET_FAILED');
}

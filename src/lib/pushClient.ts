export type PushSubscribeOutcome =
  | 'subscribed'
  | 'denied'
  | 'ios-install-required'
  | 'unsupported'
  | 'failed';

export interface PushCapabilities {
  supported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsHomeScreenForIOS: boolean;
  permission: NotificationPermission | 'unsupported';
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let swInitialized = false;

export function detectIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1)
  );
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function getPushCapabilities(): PushCapabilities {
  const isIOS = detectIOSDevice();
  const isStandalone = detectStandaloneMode();
  const hasPushApi =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const needsHomeScreenForIOS = isIOS && !isStandalone && !hasPushApi;
  const permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  return {
    supported: hasPushApi,
    isIOS,
    isStandalone,
    needsHomeScreenForIOS,
    permission,
  };
}

export function initAppServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || swInitialized) {
    return;
  }
  swInitialized = true;
  void navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(() => {
      // Ignore registration errors in restricted iframe or private contexts
    });
}

export async function getReadyServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = (async () => {
      try {
        initAppServiceWorker();
        const existing = await navigator.serviceWorker.getRegistration('/');
        if (!existing) {
          await navigator.serviceWorker
            .register('/sw.js', { scope: '/', updateViaCache: 'none' })
            .catch(() => null);
        }
        const ready = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
        ]);
        return ready;
      } catch {
        return null;
      }
    })();
  }
  return swRegistrationPromise;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function fetchVapidPublicKey(): Promise<string | null> {
  try {
    const res = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { publicKey?: string };
    return typeof data.publicKey === 'string' && data.publicKey.trim()
      ? data.publicKey.trim()
      : null;
  } catch {
    return null;
  }
}

async function saveOrderPushSubscription(
  orderId: string,
  trackingToken: string,
  subscription: PushSubscription
): Promise<boolean> {
  try {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/push-subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackingToken,
        subscription: subscription.toJSON(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function requestNotificationPermissionIfNeeded(): Promise<
  NotificationPermission | 'unsupported'
> {
  const caps = getPushCapabilities();
  if (!caps.supported) return 'unsupported';
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return 'default';
  }
}

export async function subscribeOrderToPush(
  orderId: string,
  trackingToken: string,
  options: { promptPermission?: boolean } = { promptPermission: true }
): Promise<PushSubscribeOutcome> {
  const caps = getPushCapabilities();
  if (caps.needsHomeScreenForIOS) {
    return 'ios-install-required';
  }
  if (!caps.supported) {
    return 'unsupported';
  }

  let perm: NotificationPermission = Notification.permission;
  if (perm === 'default' && options.promptPermission) {
    try {
      perm = await Notification.requestPermission();
    } catch {
      return 'failed';
    }
  }
  if (perm === 'denied') {
    return 'denied';
  }
  if (perm !== 'granted') {
    return 'failed';
  }

  try {
    const reg = await getReadyServiceWorker();
    if (!reg || !reg.pushManager) {
      return 'failed';
    }

    const publicKey = await fetchVapidPublicKey();
    if (!publicKey) {
      return 'failed';
    }

    const appServerKey = urlBase64ToUint8Array(publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    const saved = await saveOrderPushSubscription(orderId, trackingToken, sub);
    if (!saved) {
      return 'failed';
    }
    return 'subscribed';
  } catch {
    return 'failed';
  }
}

/**
 * Shows a native browser Notification when permission is granted (works in foreground
 * or background tabs even if server Web Push is unavailable). Deduplicates with SW push
 * via the same `geesha-order-{orderNumber}` tag.
 */
export async function showOrderReadyBrowserNotification(params: {
  orderId: string;
  orderNumber: number;
  customerName?: string;
  lang: 'ar' | 'en';
  onFocusOrder?: () => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const title =
    params.lang === 'ar'
      ? `طلبك جاهز للاستلام 🎉 — #${params.orderNumber}`
      : `Your Order is Ready! 🎉 — #${params.orderNumber}`;
  const body =
    params.lang === 'ar'
      ? `${params.customerName ? `تفضّل يا ${params.customerName}` : 'تفضّل'} إلى شباك استلام قيشا بايتز الآن.`
      : `${params.customerName ? `${params.customerName}, please` : 'Please'} head to the Geesha's Bite pickup window now.`;
  const tag = `geesha-order-${params.orderNumber}`;

  try {
    const reg = await getReadyServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        requireInteraction: true,
        dir: params.lang === 'ar' ? 'rtl' : 'ltr',
        lang: params.lang,
        data: {
          url: '/?track=1',
          orderId: params.orderId,
          orderNumber: params.orderNumber,
        },
      });
      return true;
    }
  } catch {
    // Fallback to direct Notification constructor below
  }

  try {
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
      requireInteraction: true,
      dir: params.lang === 'ar' ? 'rtl' : 'ltr',
      lang: params.lang,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus errors
      }
      notif.close();
      params.onFocusOrder?.();
    };
    return true;
  } catch {
    return false;
  }
}


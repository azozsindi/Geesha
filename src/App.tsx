import { useEffect, useMemo, useState } from 'react';
import {
  type AdminAuthStatus,
  type AdminUser,
  type AppView,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type MenuSettings,
} from './types/menu';
import {
  buildDefaultCategories,
  buildDefaultModifiers,
  buildDefaultProducts,
  buildDefaultSettings,
} from './catalog/defaultMenu';
import { t } from './i18n/translations';
import {
  fetchAdminAuthStatus,
  restoreAdminSession,
  subscribeAdminAuth,
} from './lib/authClient';
import {
  readCachedPublishedMenu,
  subscribeAdminDraft,
  subscribePublishedMenu,
} from './lib/menuService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { CustomerMenuView } from './components/CustomerMenuView';
import { CashierDisplayView } from './components/CashierDisplayView';
import { AdminDashboard } from './components/AdminDashboard';

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'menu';

  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) return 'admin';
  if (cleanPath === '/cashier' || cleanPath.startsWith('/cashier/')) return 'cashier';
  if (cleanPath === '/qr' || cleanPath.startsWith('/qr/')) return 'qr';
  if (cleanPath === '/menu') return 'menu';

  // Unknown paths must show a real 404 page instead of pretending to be the menu
  if (cleanPath !== '' && cleanPath !== '/') {
    return 'not-found';
  }

  const cleanHash = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase();
  if (cleanHash === 'admin') return 'admin';
  if (cleanHash === 'cashier') return 'cashier';
  if (cleanHash === 'qr') return 'qr';

  const params = new URLSearchParams(window.location.search);
  const v = params.get('view');
  if (v === 'qr' || v === 'cashier' || v === 'admin' || v === 'menu') {
    return v;
  }

  return 'menu';
}

function readInitialLang(): Language {
  if (typeof window === 'undefined') return 'ar';
  const stored = window.localStorage.getItem('qisha_lang');
  return stored === 'en' ? 'en' : 'ar';
}

function AppContent() {
  const [view, setView] = useState<AppView>(readInitialView);
  const [lang, setLang] = useState<Language>(readInitialLang);

  // Server-verified in-memory Admin Auth state (zero Firebase, zero localStorage tokens)
  const [user, setUser] = useState<AdminUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authApiUnavailable, setAuthApiUnavailable] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  // Public published catalog (pre-hydrated synchronously from local cache for 0ms skeleton)
  const initialCache = useMemo(() => readCachedPublishedMenu(), []);
  const [pubCategories, setPubCategories] = useState<MenuCategory[]>(
    () => initialCache?.categories ?? []
  );
  const [pubProducts, setPubProducts] = useState<MenuProduct[]>(
    () => initialCache?.products ?? []
  );
  const [pubModifiers, setPubModifiers] = useState<MenuModifier[]>(
    () => initialCache?.modifiers ?? []
  );
  const [pubSettings, setPubSettings] = useState<MenuSettings | null>(
    () => initialCache?.settings ?? null
  );

  // Admin draft catalog (fetched ONLY when authenticated as admin)
  const [draftCategories, setDraftCategories] = useState<MenuCategory[]>([]);
  const [draftProducts, setDraftProducts] = useState<MenuProduct[]>([]);
  const [draftModifiers, setDraftModifiers] = useState<MenuModifier[]>([]);
  const [draftSettings, setDraftSettings] = useState<MenuSettings | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  // Keep HTML dir, lang, title, and SEO meta tags synchronized with active language & route
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    window.localStorage.setItem('qisha_lang', lang);

    const setMetaTag = (selector: string, content: string) => {
      const el = document.querySelector<HTMLMetaElement>(selector);
      if (el) el.content = content;
    };

    const isPublicMenu = view === 'menu' || view === 'qr';
    const title =
      view === 'not-found'
        ? lang === 'ar'
          ? "الصفحة غير موجودة (404) | قيشا بايتز Geesha's Bite"
          : "Page Not Found (404) | Geesha's Bite (geeshabite)"
        : view === 'admin'
        ? lang === 'ar'
          ? "لوحة الإدارة | قيشا بايتز Geesha's Bite"
          : "Admin Dashboard | Geesha's Bite"
        : view === 'cashier'
        ? lang === 'ar'
          ? "شاشة الكاشير | قيشا بايتز Geesha's Bite"
          : "Cashier Display | Geesha's Bite"
        : lang === 'ar'
        ? "قيشا بايتز | Geesha's Bite (geeshabite) — فود ترك ومنيو قيشا سيجنتشر"
        : "Geesha's Bite (geeshabite) | قيشا بايتز — Food Truck & GEESHA'S SIGNATURE Menu";

    const description =
      lang === 'ar'
        ? "فود ترك قيشا بايتز Geesha's Bite (geeshabite): قيشا سيجنتشر ومشروبات باردة ولقمتنا مع عرض الافتتاح خصم 20%. يومياً 4:30 عصراً – 6:30 صباحاً، اطلب إلكترونياً واستلم من الشباك."
        : "Geesha's Bite (geeshabite) Food Truck: GEESHA'S SIGNATURE, chilled drinks & bites with 20% Opening Special. Daily 4:30 PM – 6:30 AM — order online for window pickup.";

    document.title = title;
    setMetaTag('meta[name="description"]', description);
    setMetaTag('meta[property="og:title"]', title);
    setMetaTag('meta[property="og:description"]', description);
    setMetaTag('meta[name="twitter:title"]', title);
    setMetaTag('meta[name="twitter:description"]', description);
    setMetaTag(
      'meta[name="robots"]',
      isPublicMenu
        ? 'index, follow, max-image-preview:large, max-snippet:-1'
        : 'noindex, nofollow'
    );
  }, [lang, view]);

  // Keep browser history & clean URL path synced
  useEffect(() => {
    const syncRoute = () => {
      setView(readInitialView());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigate = (nextView: AppView) => {
    setView(nextView);
    const nextPath =
      nextView === 'admin'
        ? '/admin'
        : nextView === 'cashier'
        ? '/cashier'
        : nextView === 'qr'
        ? '/qr'
        : '/';
    if (window.location.pathname !== nextPath || window.location.search || window.location.hash) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleLanguage = () => {
    setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));
  };

  const refreshAuthStatus = async () => {
    try {
      const [status] = await Promise.all([fetchAdminAuthStatus(), restoreAdminSession()]);
      setAuthStatus(status);
      setAuthApiUnavailable(false);
    } catch {
      setAuthStatus(null);
      setAuthApiUnavailable(true);
    } finally {
      setAuthLoading(false);
    }
  };

  // Subscribe to in-memory auth state & check server auth status
  useEffect(() => {
    const unsub = subscribeAdminAuth((nextUser) => {
      setUser(nextUser);
    });
    void refreshAuthStatus();
    return () => unsub();
  }, []);

  // Always load public published menu (zero login required)
  useEffect(() => {
    const unsub = subscribePublishedMenu({
      onCategories: setPubCategories,
      onProducts: setPubProducts,
      onModifiers: setPubModifiers,
      onSettings: setPubSettings,
    });
    return () => unsub();
  }, []);

  // Load admin draft catalog ONLY when authenticated
  useEffect(() => {
    if (!user) {
      setDraftReady(false);
      return;
    }
    const unsub = subscribeAdminDraft({
      onCategories: setDraftCategories,
      onProducts: setDraftProducts,
      onModifiers: setDraftModifiers,
      onSettings: setDraftSettings,
      onReady: () => setDraftReady(true),
    });
    return () => unsub();
  }, [user]);

  const isAdmin = Boolean(user);

  // Official baseline fallback when API is unreachable
  const fallbackCats = useMemo(() => buildDefaultCategories(), []);
  const fallbackProds = useMemo(() => buildDefaultProducts(), []);
  const fallbackMods = useMemo(() => buildDefaultModifiers(), []);
  const fallbackSettings = useMemo(() => buildDefaultSettings(), []);

  const isSeeded = pubSettings !== null || pubCategories.length > 0;
  const effectivePubCategories = isSeeded ? pubCategories : fallbackCats;
  const effectivePubProducts = isSeeded ? pubProducts : fallbackProds;
  const effectivePubModifiers = isSeeded ? pubModifiers : fallbackMods;
  const effectivePubSettings: MenuSettings = {
    ...fallbackSettings,
    ...(pubSettings ?? {}),
  };
  const effectiveToppingPrice = effectivePubSettings.defaultToppingPrice;

  // Real 404 Not Found Page for unknown routes
  if (view === 'not-found') {
    return (
      <div className="min-h-screen bg-[#FAFAFA] text-[#111113] flex flex-col">
        <header className="bg-white border-b border-[#E6E6E8]">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => navigate('menu')}
              className="flex items-center gap-3 cursor-pointer"
            >
              <BrandLogo lang={lang} heightClass="h-10 sm:h-11" />
              <span className="text-sm sm:text-base font-bold text-[#111113]">
                {t(lang, 'brandFull')}
              </span>
            </button>
            <button
              type="button"
              onClick={toggleLanguage}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer"
            >
              {t(lang, 'switchLang')}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E6E6E8] rounded-2xl p-8 text-center space-y-4">
            <div className="font-mono-num text-5xl font-extrabold text-[#111113] tracking-tight">
              <bdi dir="ltr">404</bdi>
            </div>
            <h1 className="text-xl font-bold text-[#111113]">
              {lang === 'ar' ? 'الصفحة غير موجودة' : 'Page Not Found'}
            </h1>
            <p className="text-sm text-[#5C5C62] leading-relaxed">
              {lang === 'ar'
                ? 'عذراً، الرابط الذي حاولت فتحه غير متوفر. يمكنك العودة إلى منيو قيشا بايتز وتصفح جميع الأصناف.'
                : "Sorry, the page you are looking for doesn't exist. Head back to the Geesha's Bite menu to browse our items."}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate('menu')}
                className="w-full py-3 px-5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-bold rounded-xl transition-colors cursor-pointer"
              >
                {lang === 'ar' ? 'العودة للمنيو' : 'Back to Menu'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Standalone Digital Customer Menu on / and /qr (instant first paint — zero blocking skeleton)
  if (view === 'menu' || view === 'qr') {
    return (
      <CustomerMenuView
        mode="qr"
        lang={lang}
        categories={effectivePubCategories}
        products={effectivePubProducts}
        modifiers={effectivePubModifiers}
        defaultToppingPrice={effectiveToppingPrice}
        storeSettings={effectivePubSettings}
        loading={false}
        onToggleLanguage={toggleLanguage}
      />
    );
  }

  // Standalone Cashier Display route
  if (view === 'cashier') {
    return (
      <CashierDisplayView
        lang={lang}
        categories={effectivePubCategories}
        products={effectivePubProducts}
        modifiers={effectivePubModifiers}
        defaultToppingPrice={effectiveToppingPrice}
        onToggleLanguage={toggleLanguage}
        onNavigate={navigate}
      />
    );
  }

  // Admin Dashboard (/admin)
  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113]">
      <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => navigate('admin')}
            className="flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandLogo lang={lang} heightClass="h-10 sm:h-11" />
            <span className="text-sm sm:text-base font-bold tracking-tight text-[#111113]">
              {t(lang, 'brandFull')}
            </span>
          </button>

          {isAdmin && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5C5C62]">
              <button
                type="button"
                onClick={() => navigate('admin')}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  view === 'admin'
                    ? 'text-[#111113] font-semibold border-[#111113]'
                    : 'border-transparent hover:text-[#111113]'
                }`}
              >
                {t(lang, 'navAdmin')}
              </button>
            </nav>
          )}

          <div className="shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#111113] hover:bg-[#27272A] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {t(lang, 'switchLang')}
            </button>
          </div>
        </div>

        {isAdmin && (
          <div className="md:hidden border-t border-[#F0F0F2] px-4 py-2 flex items-center justify-start gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => navigate('admin')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'admin' ? 'bg-[#111113] text-white' : 'text-[#5C5C62]'
              }`}
            >
              {t(lang, 'navAdmin')}
            </button>
          </div>
        )}
      </header>

      <AdminDashboard
        lang={lang}
        user={user}
        authStatus={authStatus}
        authApiUnavailable={authApiUnavailable}
        authLoading={authLoading}
        draftLoading={!draftReady}
        categories={draftCategories}
        products={draftProducts}
        modifiers={draftModifiers}
        settings={draftSettings}
        publishedCategories={effectivePubCategories}
        publishedProducts={effectivePubProducts}
        publishedModifiers={effectivePubModifiers}
        publishedSettings={effectivePubSettings}
        publishedProductsCount={
          effectivePubProducts.filter((p) => p.visible && p.isApproved).length
        }
        onToggleLanguage={toggleLanguage}
        onNavigate={navigate}
        onAuthStatusRefresh={refreshAuthStatus}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

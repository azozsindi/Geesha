import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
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
} from './data/defaultMenu';
import { t } from './i18n/translations';
import { auth } from './lib/firebase';
import {
  ensureCatalogSeeded,
  subscribeAdminDraft,
  subscribePublishedMenu,
  verifyIsAdmin,
} from './lib/menuService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BrandLogo } from './components/BrandLogo';
import { CustomerMenuView } from './components/CustomerMenuView';
import { CashierDisplayView } from './components/CashierDisplayView';
import { AdminDashboard } from './components/AdminDashboard';

function readInitialView(): AppView {
  if (typeof window === 'undefined') return 'menu';

  // 1. Clean path-based routing (/admin, /cashier, /qr)
  const cleanPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) return 'admin';
  if (cleanPath === '/cashier' || cleanPath.startsWith('/cashier/')) return 'cashier';
  if (cleanPath === '/qr' || cleanPath.startsWith('/qr/')) return 'qr';

  // 2. Hash fallback (#/admin, #admin)
  const cleanHash = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase();
  if (cleanHash === 'admin') return 'admin';
  if (cleanHash === 'cashier') return 'cashier';
  if (cleanHash === 'qr') return 'qr';

  // 3. Query param fallback (?view=admin)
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

  // Firebase Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Public published catalog (Firestore live sync)
  const [pubCategories, setPubCategories] = useState<MenuCategory[]>([]);
  const [pubProducts, setPubProducts] = useState<MenuProduct[]>([]);
  const [pubModifiers, setPubModifiers] = useState<MenuModifier[]>([]);
  const [pubSettings, setPubSettings] = useState<MenuSettings | null>(null);
  const [pubReady, setPubReady] = useState(false);

  // Admin draft catalog (Firestore live sync — subscribed ONLY when authenticated as admin)
  const [draftCategories, setDraftCategories] = useState<MenuCategory[]>([]);
  const [draftProducts, setDraftProducts] = useState<MenuProduct[]>([]);
  const [draftModifiers, setDraftModifiers] = useState<MenuModifier[]>([]);
  const [draftSettings, setDraftSettings] = useState<MenuSettings | null>(null);
  const [draftReady, setDraftReady] = useState(false);

  // Keep HTML dir and lang attributes synchronized
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    window.localStorage.setItem('qisha_lang', lang);
  }, [lang]);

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

  // Subscribe to Firebase Auth & verify Admin access
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const adminOk = await verifyIsAdmin(nextUser);
        setIsAdmin(adminOk);
        if (adminOk) {
          await ensureCatalogSeeded(nextUser.uid);
        }
      } else {
        setIsAdmin(false);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  // Always subscribe to public published menu (zero login required)
  useEffect(() => {
    const unsub = subscribePublishedMenu({
      onCategories: setPubCategories,
      onProducts: setPubProducts,
      onModifiers: setPubModifiers,
      onSettings: setPubSettings,
      onReady: () => setPubReady(true),
    });
    return () => unsub();
  }, []);

  // Subscribe to admin draft collections ONLY when auth is ready & verified admin
  useEffect(() => {
    if (authLoading || !user || !isAdmin) {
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
  }, [authLoading, user, isAdmin]);

  // Official baseline fallback strictly until first Admin login seeds Firestore
  const fallbackCats = useMemo(() => buildDefaultCategories(), []);
  const fallbackProds = useMemo(() => buildDefaultProducts(), []);
  const fallbackMods = useMemo(() => buildDefaultModifiers(), []);
  const fallbackSettings = useMemo(() => buildDefaultSettings(), []);

  const isSeeded = pubSettings !== null || pubCategories.length > 0;
  const effectivePubCategories = isSeeded ? pubCategories : fallbackCats;
  const effectivePubProducts = isSeeded ? pubProducts : fallbackProds;
  const effectivePubModifiers = isSeeded ? pubModifiers : fallbackMods;
  const effectiveToppingPrice =
    pubSettings?.defaultToppingPrice ?? fallbackSettings.defaultToppingPrice;

  // Standalone Mobile QR Menu (zero clutter, zero admin nav)
  if (view === 'qr') {
    return (
      <CustomerMenuView
        mode="qr"
        lang={lang}
        categories={effectivePubCategories}
        products={effectivePubProducts}
        modifiers={effectivePubModifiers}
        defaultToppingPrice={effectiveToppingPrice}
        loading={!pubReady}
        onToggleLanguage={toggleLanguage}
      />
    );
  }

  // Standalone Cashier / Digital Menu Board Display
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

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-[#111113]">
      {/* Top Header: Clean Customer Header on /, Management Nav ONLY on /admin */}
      <header className="bg-white border-b border-[#E6E6E8] sticky top-0 z-30 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark + Official Logo */}
          <button
            type="button"
            onClick={() => navigate('menu')}
            className="flex items-center gap-3 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandLogo lang={lang} heightClass="h-9 sm:h-10" />
            <span className="text-sm sm:text-base font-bold tracking-tight text-[#111113]">
              {t(lang, 'brandFull')}
            </span>
          </button>

          {/* Zone 2: Management Links shown ONLY inside authenticated /admin dashboard */}
          {view === 'admin' && isAdmin && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5C5C62]">
              {(
                [
                  { id: 'menu', label: t(lang, 'navMenu') },
                  { id: 'qr', label: t(lang, 'navQr') },
                  { id: 'cashier', label: t(lang, 'navCashier') },
                  { id: 'admin', label: t(lang, 'navAdmin') },
                ] as const
              ).map((link) => {
                const active = view === link.id;
                return (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => navigate(link.id)}
                    className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                      active
                        ? 'text-[#111113] font-semibold border-[#111113]'
                        : 'border-transparent hover:text-[#111113]'
                    }`}
                  >
                    {link.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Zone 3: Language Toggle */}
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

        {/* Compact Mobile Navigation Row — shown ONLY inside authenticated /admin dashboard */}
        {view === 'admin' && isAdmin && (
          <div className="md:hidden border-t border-[#F0F0F2] px-4 py-2 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'menu', label: t(lang, 'navMenu') },
                { id: 'qr', label: t(lang, 'navQr') },
                { id: 'cashier', label: t(lang, 'navCashier') },
                { id: 'admin', label: t(lang, 'navAdmin') },
              ] as const
            ).map((link) => {
              const active = view === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => navigate(link.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-[#111113] text-white' : 'text-[#5C5C62]'
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Main Active View */}
      {view === 'admin' ? (
        <AdminDashboard
          lang={lang}
          user={user}
          authLoading={authLoading}
          isAdmin={isAdmin}
          draftLoading={!draftReady}
          categories={draftCategories}
          products={draftProducts}
          modifiers={draftModifiers}
          settings={draftSettings}
          onToggleLanguage={toggleLanguage}
          onNavigate={navigate}
        />
      ) : (
        <CustomerMenuView
          mode="home"
          lang={lang}
          categories={effectivePubCategories}
          products={effectivePubProducts}
          modifiers={effectivePubModifiers}
          defaultToppingPrice={effectiveToppingPrice}
          loading={!pubReady}
          onToggleLanguage={toggleLanguage}
          onNavigate={navigate}
        />
      )}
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

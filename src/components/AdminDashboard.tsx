import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  BellRing,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  FolderKanban,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Megaphone,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  Search,
  Sliders,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  SCHEMA_LIMITS,
  type AdminAuthStatus,
  type AdminUser,
  type AppView,
  type CancelOrderDetails,
  type CustomerOrder,
  type Language,
  type MenuCategory,
  type MenuModifier,
  type MenuProduct,
  type MenuSettings,
  type ModifierType,
  type OrderAuditEvent,
  type OrderStatus,
  type RecordOrderRefundPayload,
} from '../types/menu';
import { t } from '../i18n/translations';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import {
  changeAdminPassword,
  claimFirstRunAdmin,
  resetAdminPasswordWithRecovery,
  signInAdminWithCredentials,
  signOutAdmin,
} from '../lib/authClient';
import { compressImageFile } from '../lib/imageUtils';
import {
  createCategory,
  createModifier,
  createProduct,
  deleteCategory,
  deleteModifier,
  deleteProduct,
  publishDraftToLive,
  restoreDraftFromPublished,
  restoreFactoryDefaults,
  swapCategoryOrder,
  swapProductOrder,
  updateCategory,
  updateDefaultToppingPrice,
  updateModifier,
  updateProduct,
  updateStoreContactSettings,
  updateAutoPrintSetting,
} from '../lib/menuService';
import { useEscapeKey } from '../lib/useEscapeKey';
import {
  clearCompletedAdminOrders,
  deleteAdminOrder,
  fetchAdminOrders,
  recordAdminOrderRefund,
  updateAdminOrderStatus,
} from '../lib/orderService';
import {
  bindAutoAudioUnlock,
  playAdminNewOrderBell,
  unlockAudioAlerts,
} from '../lib/alertSound';
import { printThermalReceipt } from '../lib/thermalReceiptPrint';
import { ProductImage } from './ProductImage';
import { BrandLogo } from './BrandLogo';
import { QrStudioPanel } from './QrStudioPanel';
import { CustomerMenuView } from './CustomerMenuView';
import { PrintableMenuModal } from './PrintableMenuModal';
import { AdminOrdersPanel } from './AdminOrdersPanel';
import { AdminManualOrderModal } from './AdminManualOrderModal';
import { AdminSalesSummary } from './AdminSalesSummary';
import { AdminAuditLogPanel } from './AdminAuditLogPanel';
import { AdminLoyaltyPanel } from './AdminLoyaltyPanel';
import { AdminPromoPanel } from './AdminPromoPanel';
import { ThermalReceiptPreviewModal } from './ThermalReceiptPreviewModal';
import {
  formatCategoryName,
  formatDisplayName,
  formatFoodSizeLabel,
  formatProductPortion,
} from '../lib/formatters';
import {
  SIGNATURE_BILINGUAL_TITLE,
  SIGNATURE_PRODUCT_ID,
  formatSar,
  resolveItemPricing,
} from '../lib/pricing';

type AdminTab =
  | 'orders'
  | 'sales'
  | 'audit'
  | 'loyalty'
  | 'promos'
  | 'products'
  | 'categories'
  | 'modifiers'
  | 'qr'
  | 'publish';

interface AdminDashboardProps {
  lang: Language;
  user: AdminUser | null;
  authStatus: AdminAuthStatus | null;
  authApiUnavailable: boolean;
  authLoading: boolean;
  draftLoading: boolean;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  settings: MenuSettings | null;
  publishedCategories?: MenuCategory[];
  publishedProducts?: MenuProduct[];
  publishedModifiers?: MenuModifier[];
  publishedSettings?: MenuSettings | null;
  publishedProductsCount?: number;
  onToggleLanguage: () => void;
  onNavigate: (view: AppView) => void;
  onAuthStatusRefresh: () => Promise<void>;
}

export function AdminDashboard({
  lang,
  user,
  authStatus,
  authApiUnavailable,
  authLoading,
  draftLoading,
  categories,
  products,
  modifiers,
  settings,
  publishedCategories,
  publishedProducts,
  publishedModifiers,
  publishedSettings,
  publishedProductsCount,
  onToggleLanguage,
  onNavigate,
  onAuthStatusRefresh,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);
  const [manualOrderOpen, setManualOrderOpen] = useState(false);

  // Incoming Orders live state (auto-refreshed every 4s while signed in)
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [auditLog, setAuditLog] = useState<OrderAuditEvent[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ephemeralStorage, setEphemeralStorage] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('geesha_admin_sound_enabled') !== 'false';
  });
  const [autoPrintEnabled, setAutoPrintEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('geesha_admin_autoprint_enabled') !== 'false';
  });
  const [autoPrintSaving, setAutoPrintSaving] = useState(false);
  const [pendingPrintOrders, setPendingPrintOrders] = useState<CustomerOrder[]>([]);
  const [previewReceiptOrder, setPreviewReceiptOrder] = useState<CustomerOrder | null>(null);
  const seenOrderIdsRef = useRef<Set<string> | null>(null);
  const autoPrintedOrderIdsRef = useRef<Set<string>>(new Set());
  const autoPrintEnabledRef = useRef<boolean>(autoPrintEnabled);
  const lastAutoPrintToggleAtRef = useRef<number>(0);

  useEffect(() => {
    autoPrintEnabledRef.current = autoPrintEnabled;
  }, [autoPrintEnabled]);

  // Sync persisted auto-print setting from server when Admin settings load (ignore stale poll within 2.5s of user toggle)
  useEffect(() => {
    if (settings?.autoPrintThermalReceipt !== undefined) {
      if (Date.now() - lastAutoPrintToggleAtRef.current < 2500) {
        return;
      }
      const serverVal = settings.autoPrintThermalReceipt !== false;
      setAutoPrintEnabled(serverVal);
      autoPrintEnabledRef.current = serverVal;
      try {
        window.localStorage.setItem('geesha_admin_autoprint_enabled', serverVal ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
  }, [settings?.autoPrintThermalReceipt]);

  // Unlock browser Web Audio on first tap/click anywhere in Admin so new-order bell never fails
  useEffect(() => {
    return bindAutoAudioUnlock();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('geesha_admin_sound_enabled', soundEnabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, [soundEnabled]);

  const handlePrintThermalOrder = useCallback(
    async (order: CustomerOrder, isAuto = false) => {
      const outcome = await printThermalReceipt(order, {
        lang,
        settings: settings ?? publishedSettings ?? null,
        auto: isAuto,
      });
      if (outcome.status === 'blocked') {
        setPendingPrintOrders((prev) =>
          prev.some((p) => p.id === order.id) ? prev : [order, ...prev]
        );
      } else {
        setPendingPrintOrders((prev) => prev.filter((p) => p.id !== order.id));
      }
    },
    [lang, publishedSettings, settings]
  );

  const handleToggleAutoPrint = useCallback(async () => {
    const next = !autoPrintEnabledRef.current;
    lastAutoPrintToggleAtRef.current = Date.now();
    setAutoPrintEnabled(next);
    autoPrintEnabledRef.current = next;
    if (!next) {
      setPendingPrintOrders([]);
    }
    try {
      window.localStorage.setItem('geesha_admin_autoprint_enabled', next ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
    setAutoPrintSaving(true);
    try {
      const confirmed = await updateAutoPrintSetting(next);
      setAutoPrintEnabled(confirmed);
      autoPrintEnabledRef.current = confirmed;
      try {
        window.localStorage.setItem('geesha_admin_autoprint_enabled', confirmed ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    } catch {
      // Keep localStorage preference active even if network temporarily fails
    } finally {
      setAutoPrintSaving(false);
    }
  }, []);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setOrdersLoading(true);
      try {
        const data = await fetchAdminOrders();
        const incomingOrders = data.orders ?? [];
        if (seenOrderIdsRef.current !== null) {
          const brandNewOrders = incomingOrders.filter(
            (o) => o.status === 'new' && !seenOrderIdsRef.current!.has(o.id)
          );
          if (brandNewOrders.length > 0) {
            if (soundEnabled) {
              playAdminNewOrderBell();
            }
            if (autoPrintEnabledRef.current) {
              for (const freshOrder of brandNewOrders) {
                if (!autoPrintedOrderIdsRef.current.has(freshOrder.id)) {
                  autoPrintedOrderIdsRef.current.add(freshOrder.id);
                  void handlePrintThermalOrder(freshOrder, true);
                }
              }
            }
          }
        }
        seenOrderIdsRef.current = new Set(incomingOrders.map((o) => o.id));
        setOrders(incomingOrders);
        setAuditLog(Array.isArray(data.auditLog) ? data.auditLog : []);
        setEphemeralStorage(Boolean(data.ephemeralStorage));
        setOrdersError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg !== 'SESSION_EXPIRED') {
          setOrdersError(
            lang === 'ar'
              ? 'تعذّر تحديث قائمة الطلبات حالياً. اضغط «تحديث» لإعادة المحاولة.'
              : 'Could not refresh orders right now. Click Refresh to try again.'
          );
        }
      } finally {
        if (!silent) setOrdersLoading(false);
      }
    },
    [handlePrintThermalOrder, lang, soundEnabled, user]
  );

  useEffect(() => {
    if (!user) {
      setOrders([]);
      setAuditLog([]);
      setOrdersError(null);
      setEphemeralStorage(false);
      seenOrderIdsRef.current = null;
      return;
    }
    void loadOrders(false);
    const timer = window.setInterval(() => {
      void loadOrders(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadOrders, user]);

  // Username & Password Auth Form State (First-run claim when unconfigured, else login/reset)
  const isFirstRunSetup = authStatus !== null && !authStatus.configured;
  const [usernameInput, setUsernameInput] = useState('ADMINX');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [freshRecoveryCode, setFreshRecoveryCode] = useState<string | null>(null);
  const [recoveryCopied, setRecoveryCopied] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authNotice, setAuthNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // In-Dashboard Change Password Modal State
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPwdInput, setCurrentPwdInput] = useState('');
  const [newPwdInput, setNewPwdInput] = useState('');
  const [confirmNewPwdInput, setConfirmNewPwdInput] = useState('');
  const [showModalPwd, setShowModalPwd] = useState(false);
  const [pwdModalError, setPwdModalError] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);

  const normalizeDigitsInput = (val: string) =>
    val
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  useEffect(() => {
    if (authStatus?.defaultUsername) {
      setUsernameInput(authStatus.defaultUsername);
    }
  }, [authStatus?.defaultUsername]);

  // Filters
  const [productCatFilter, setProductCatFilter] = useState<string>('all');
  const [productSearch, setProductSearch] = useState('');
  const [modifierTypeFilter, setModifierTypeFilter] = useState<'all' | ModifierType>('all');

  // Feedback toast & busy states
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modals state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<MenuProduct | null>(null);
  const [productForm, setProductForm] = useState({
    categoryId: '',
    nameAr: '',
    nameEn: '',
    descriptionAr: '',
    descriptionEn: '',
    price: '',
    largePrice: '',
    smallSizeLabel: '',
    largeSizeLabel: '',
    volumeMl: '',
    volumeApprox: false,
    imageUrl: '',
    isPlaceholderImage: true,
    available: true,
    visible: true,
    isApproved: true,
    needsNameReview: false,
    supportsModifiers: false,
  });

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<MenuCategory | null>(null);
  const [categoryForm, setCategoryForm] = useState({
    nameAr: '',
    nameEn: '',
    subtitleAr: '',
    subtitleEn: '',
    imageUrl: '',
    visible: true,
  });

  const [modifierModalOpen, setModifierModalOpen] = useState(false);
  const [editingModifier, setEditingModifier] = useState<MenuModifier | null>(null);
  const [modifierForm, setModifierForm] = useState({
    type: 'topping' as ModifierType,
    nameAr: '',
    nameEn: '',
    price: '3',
    imageUrl: '',
    productIds: [] as string[],
    active: true,
    isApproved: true,
  });

  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [toppingPriceInput, setToppingPriceInput] = useState<string>('');
  const [storeInfoForm, setStoreInfoForm] = useState({
    contactPhone: '',
    whatsappNumber: '',
    locationAr: '',
    locationEn: '',
    mapsUrl: '',
    workingHoursAr: '',
    workingHoursEn: '',
    instagramHandle: '',
    tiktokHandle: '',
    snapchatHandle: '',
  });

  useEffect(() => {
    if (!settings) return;
    setStoreInfoForm({
      contactPhone: settings.contactPhone ?? '',
      whatsappNumber: settings.whatsappNumber ?? '',
      locationAr: settings.locationAr ?? '',
      locationEn: settings.locationEn ?? '',
      mapsUrl: settings.mapsUrl ?? '',
      workingHoursAr: settings.workingHoursAr ?? '',
      workingHoursEn: settings.workingHoursEn ?? '',
      instagramHandle: settings.instagramHandle ?? '',
      tiktokHandle: settings.tiktokHandle ?? '',
      snapchatHandle: settings.snapchatHandle ?? '',
    });
  }, [settings]);

  const anyAdminModalOpen = Boolean(
    confirmDialog ||
      productModalOpen ||
      categoryModalOpen ||
      modifierModalOpen ||
      passwordModalOpen
  );

  useEscapeKey(anyAdminModalOpen, () => {
    if (confirmDialog) {
      setConfirmDialog(null);
    } else if (productModalOpen) {
      setProductModalOpen(false);
    } else if (categoryModalOpen) {
      setCategoryModalOpen(false);
    } else if (modifierModalOpen) {
      setModifierModalOpen(false);
    } else if (passwordModalOpen) {
      setPasswordModalOpen(false);
    }
  });

  const handleSaveStoreInfo = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('save-store-info');
    try {
      await updateStoreContactSettings(storeInfoForm, user?.uid);
      showNotice(
        'success',
        lang === 'ar'
          ? 'تم حفظ وتحديث بيانات التواصل والموقع وساعات العمل في المنيو.'
          : 'Store contact, location, and hours saved and live on the menu.'
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusyAction(null);
    }
  };

  const showNotice = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const defaultToppingPrice = settings?.defaultToppingPrice ?? 3;

  const pendingItemsCount = useMemo(() => {
    const pCount = products.filter((p) => !p.isApproved || p.needsNameReview).length;
    const mCount = modifiers.filter((m) => !m.isApproved).length;
    return pCount + mCount;
  }, [products, modifiers]);

  const hasLegacyDraftCatalog = useMemo(() => {
    return (
      products.some(
        (p) =>
          p.id === 'prod_snack_second' ||
          p.id === 'prod_cup_crunch' ||
          p.id === 'prod_special_item'
      ) || modifiers.some((m) => m.id === 'mod_bowl_opt_1')
    );
  }, [products, modifiers]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        if (productCatFilter !== 'all' && p.categoryId !== productCatFilter) return false;
        if (!q) return true;
        return (
          p.nameAr.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          formatDisplayName(p.nameAr).toLowerCase().includes(q) ||
          formatDisplayName(p.nameEn).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const catA = categories.find((c) => c.id === a.categoryId)?.sortOrder ?? 999;
        const catB = categories.find((c) => c.id === b.categoryId)?.sortOrder ?? 999;
        if (catA !== catB) return catA - catB;
        return a.sortOrder - b.sortOrder;
      });
  }, [products, categories, productCatFilter, productSearch]);

  const filteredModifiers = useMemo(() => {
    return modifiers
      .filter((m) => (modifierTypeFilter === 'all' ? true : m.type === modifierTypeFilter))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [modifiers, modifierTypeFilter]);

  const activeOrdersCount = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'new' || o.status === 'preparing' || o.status === 'ready'
      ).length,
    [orders]
  );

  const newOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'new').length,
    [orders]
  );

  // =========================================================================
  // Auth Gate Screens (Zero Firebase — Direct Server Username & Password)
  // =========================================================================

  const formatAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('INVALID_CREDENTIALS')) {
      return lang === 'ar'
        ? 'اسم المستخدم أو كلمة المرور غير صحيحة. تأكد من لغة لوحة المفاتيح وحالة الأحرف الكبيرة والصغيرة.'
        : 'Invalid username or password. Please check keyboard layout and uppercase/lowercase letters.';
    }
    if (raw.includes('INVALID_RECOVERY_CODE')) {
      return lang === 'ar'
        ? 'رمز الاسترداد غير صحيح.'
        : 'Invalid recovery code.';
    }
    if (raw.includes('MANAGED_BY_ENV')) {
      return lang === 'ar'
        ? 'كلمة المرور مُدارة من إعدادات البيئة (Vercel Environment Variables) ولا يمكن تغييرها من هنا.'
        : 'Password is managed via Vercel Environment Variables.';
    }
    if (raw.includes('TOO_MANY_ATTEMPTS')) {
      return lang === 'ar'
        ? 'محاولات كثيرة جداً، يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.'
        : 'Too many attempts. Please wait a moment and try again.';
    }
    if (raw.includes('WEAK_PASSWORD')) {
      return lang === 'ar'
        ? 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.'
        : 'Password must be at least 8 characters.';
    }
    if (raw.includes('INVALID_USERNAME')) {
      return lang === 'ar'
        ? 'يرجى إدخال اسم مستخدم صحيح (أحرف إنجليزية أو أرقام بدون مسافات).'
        : 'Please enter a valid username (letters, digits, ., _, -).';
    }
    if (raw.includes('ADMIN_ALREADY_CONFIGURED')) {
      return lang === 'ar'
        ? 'تم إعداد حساب المدير مسبقاً. يرجى تسجيل الدخول.'
        : 'Admin account is already set up. Please sign in.';
    }
    if (raw.includes('ADMIN_NOT_CONFIGURED')) {
      return lang === 'ar'
        ? 'لم يتم إعداد كلمة مرور المدير بعد. يرجى تحديث الصفحة لإعدادها.'
        : 'Admin password is not configured yet. Refresh to set it up.';
    }
    if (raw.includes('MISSING_CREDENTIALS')) {
      return lang === 'ar'
        ? 'يرجى إدخال اسم المستخدم وكلمة المرور.'
        : 'Please enter both username and password.';
    }
    if (raw.includes('API_UNAVAILABLE')) {
      return lang === 'ar'
        ? 'خادم تسجيل الدخول غير متاح على هذا الرابط حالياً. يرجى إعادة نشر آخر تحديث للمشروع ثم المحاولة مرة أخرى.'
        : 'The login API is not reachable on this deployment yet. Please redeploy the latest update and try again.';
    }
    if (raw.includes('SERVER_ERROR')) {
      return lang === 'ar'
        ? 'حدث خطأ مؤقت في الخادم، يرجى المحاولة مرة أخرى.'
        : 'Temporary server error. Please try again.';
    }
    return raw;
  };

  const handleAuthFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthNotice(null);

    const cleanUsername = normalizeDigitsInput(usernameInput).trim();
    const cleanPassword = normalizeDigitsInput(passwordInput).trim();
    const cleanConfirm = normalizeDigitsInput(confirmPasswordInput).trim();

    if (resetMode) {
      if (!recoveryCodeInput.trim()) {
        setAuthNotice({
          type: 'error',
          text: lang === 'ar' ? 'يرجى إدخال رمز الاسترداد.' : 'Please enter your recovery code.',
        });
        return;
      }
      if (cleanPassword.length < 8) {
        setAuthNotice({
          type: 'error',
          text:
            lang === 'ar'
              ? 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.'
              : 'New password must be at least 8 characters.',
        });
        return;
      }
      if (cleanPassword !== cleanConfirm) {
        setAuthNotice({
          type: 'error',
          text: lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.',
        });
        return;
      }

      unlockAudioAlerts();
      setAuthSubmitting(true);
      try {
        const res = await resetAdminPasswordWithRecovery(recoveryCodeInput.trim(), cleanPassword);
        if (res.recoveryCode) {
          setFreshRecoveryCode(res.recoveryCode);
          setRecoveryCopied(false);
        }
        setResetMode(false);
        setRecoveryCodeInput('');
        setPasswordInput('');
        setConfirmPasswordInput('');
        await onAuthStatusRefresh();
      } catch (err) {
        setAuthNotice({ type: 'error', text: formatAuthError(err) });
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    if (!cleanUsername) {
      setAuthNotice({
        type: 'error',
        text: lang === 'ar' ? 'يرجى إدخال اسم المستخدم.' : 'Please enter your username.',
      });
      return;
    }

    if (isFirstRunSetup) {
      if (cleanPassword.length < 8) {
        setAuthNotice({
          type: 'error',
          text:
            lang === 'ar'
              ? 'لاختيار كلمة مرور قوية، استخدم 8 أحرف على الأقل.'
              : 'Please choose a strong password with at least 8 characters.',
        });
        return;
      }
      if (cleanPassword !== cleanConfirm) {
        setAuthNotice({
          type: 'error',
          text: lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.',
        });
        return;
      }
    } else if (!cleanPassword) {
      setAuthNotice({
        type: 'error',
        text: lang === 'ar' ? 'يرجى إدخال كلمة المرور.' : 'Please enter your password.',
      });
      return;
    }

    unlockAudioAlerts();
    setAuthSubmitting(true);
    try {
      if (isFirstRunSetup) {
        const claimed = await claimFirstRunAdmin(cleanUsername, cleanPassword);
        if (claimed.recoveryCode) {
          setFreshRecoveryCode(claimed.recoveryCode);
          setRecoveryCopied(false);
        }
        await onAuthStatusRefresh();
      } else {
        await signInAdminWithCredentials(cleanUsername, cleanPassword);
      }
      setPasswordInput('');
      setConfirmPasswordInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('ADMIN_ALREADY_CONFIGURED') || msg.includes('ADMIN_NOT_CONFIGURED')) {
        await onAuthStatusRefresh();
      }
      setAuthNotice({ type: 'error', text: formatAuthError(err) });
    } finally {
      setAuthSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="text-sm text-[#5C5C62]">{t(lang, 'loadingAdmin')}</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[82vh] flex items-center justify-center p-4 sm:p-6 bg-[#FAFAFA]">
        <div className="max-w-md w-full bg-white border border-[#E6E6E8] rounded-2xl p-6 sm:p-8">
          <div className="text-center mb-6">
            <div className="flex justify-center mb-4">
              <BrandLogo lang={lang} heightClass="h-12" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#111113]">
              {resetMode
                ? lang === 'ar'
                  ? 'إعادة تعيين كلمة المرور'
                  : 'Reset Admin Password'
                : isFirstRunSetup
                ? lang === 'ar'
                  ? 'إعداد حساب المدير لأول مرة'
                  : 'First-Time Admin Setup'
                : t(lang, 'adminLoginTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-[#5C5C62] leading-relaxed mt-1.5">
              {resetMode
                ? lang === 'ar'
                  ? 'أدخل رمز الاسترداد الخاص بك واختر كلمة مرور جديدة للدخول فوراً.'
                  : 'Enter your recovery code and choose a new password to sign in immediately.'
                : isFirstRunSetup
                ? lang === 'ar'
                  ? 'اختر اسم المستخدم وكلمة المرور لحماية لوحة تحكم قيشا بايتز، وسيتم إنشاء رمز استرداد احتياطي لك.'
                  : "Set your admin username and password to secure Geesha's Bite dashboard. A backup recovery code will be generated."
                : t(lang, 'adminLoginSubtitle')}
            </p>
          </div>

          {authApiUnavailable && (
            <div className="mb-5 p-4 rounded-xl border border-[#111113] bg-[#FAFAFA] space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-[#111113] leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  {lang === 'ar'
                    ? 'تعذّر الاتصال بخادم تسجيل الدخول (/api). إذا كنت تفتح الموقع من Vercel، يرجى رفع آخر تحديث للتطبيق والتأكد من إضافة ADMIN_USERNAME و ADMIN_PASSWORD في إعدادات المشروع ثم إعادة المحاولة.'
                    : 'Could not reach the login backend (/api). If you are using Vercel, please redeploy the latest build and ensure ADMIN_USERNAME and ADMIN_PASSWORD are set in Environment Variables.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onAuthStatusRefresh()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#111113] bg-white border border-[#111113] hover:bg-[#111113] hover:text-white rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إعادة فحص الاتصال' : 'Retry Connection'}</span>
              </button>
            </div>
          )}

          <form onSubmit={handleAuthFormSubmit} className="space-y-4">
            {resetMode ? (
              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1.5">
                  {lang === 'ar' ? 'رمز الاسترداد' : 'Recovery Code'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="text"
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(normalizeDigitsInput(e.target.value))}
                    placeholder="GB-XXXX-XXXX-XXXX"
                    className="w-full ps-10 pe-3.5 py-2.5 text-sm font-mono bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1.5">
                  {t(lang, 'usernameLabel')}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="text"
                    dir="ltr"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(normalizeDigitsInput(e.target.value))}
                    placeholder="ADMINX"
                    className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#111113] mb-1.5">
                {resetMode
                  ? lang === 'ar'
                    ? 'كلمة المرور الجديدة'
                    : 'New Password'
                  : t(lang, 'passwordLabel')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete={isFirstRunSetup || resetMode ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(normalizeDigitsInput(e.target.value))}
                  placeholder="••••••••"
                  className="w-full ps-10 pe-10 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 -translate-y-1/2 end-3 text-[#71717A] hover:text-[#111113] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {(isFirstRunSetup || resetMode) && (
              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1.5">
                  {t(lang, 'confirmPasswordLabel')}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(normalizeDigitsInput(e.target.value))}
                    placeholder="••••••••"
                    className="w-full ps-10 pe-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none text-[#111113]"
                  />
                </div>
              </div>
            )}

            {authNotice && (
              <div
                className={`p-3 rounded-lg text-xs leading-relaxed border ${
                  authNotice.type === 'success'
                    ? 'bg-[#FAFAFA] border-[#111113] text-[#111113]'
                    : 'bg-[#111113] border-[#111113] text-white'
                }`}
              >
                {authNotice.text}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>
                {authSubmitting
                  ? t(lang, 'signingIn')
                  : resetMode
                  ? lang === 'ar'
                    ? 'تعيين كلمة المرور الجديدة والدخول'
                    : 'Set New Password & Sign In'
                  : isFirstRunSetup
                  ? lang === 'ar'
                    ? 'حفظ كلمة المرور والدخول'
                    : 'Save Password & Sign In'
                  : t(lang, 'signInBtn')}
              </span>
            </button>

            {!isFirstRunSetup && !authStatus?.usesEnvCredentials && (
              <div className="pt-2 text-center space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetMode((prev) => !prev);
                    setAuthNotice(null);
                    setPasswordInput('');
                    setConfirmPasswordInput('');
                  }}
                  className="text-xs font-semibold text-[#5C5C62] hover:text-[#111113] underline underline-offset-4 cursor-pointer"
                >
                  {resetMode
                    ? lang === 'ar'
                      ? 'العودة لتسجيل الدخول'
                      : 'Back to Sign In'
                    : lang === 'ar'
                    ? 'نسيت كلمة المرور؟ إعادة التعيين برمز الاسترداد'
                    : 'Forgot password? Reset with recovery code'}
                </button>
                {resetMode && (
                  <p className="text-[11px] text-[#71717A] leading-relaxed">
                    {lang === 'ar'
                      ? 'إذا لم تحفظ رمز الاسترداد بعد، يمكنك تثبيت كلمة المرور مباشرة بإضافة ADMIN_PASSWORD في إعدادات Vercel ثم Redeploy.'
                      : 'If you do not have a recovery code yet, add ADMIN_PASSWORD in Vercel Environment Variables and redeploy.'}
                  </p>
                )}
              </div>
            )}
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Pre-Publish Live Draft Preview Mode
  // =========================================================================

  if (previewOpen) {
    return (
      <CustomerMenuView
        mode="preview"
        lang={lang}
        categories={categories}
        products={products}
        modifiers={modifiers}
        defaultToppingPrice={defaultToppingPrice}
        loading={draftLoading}
        onToggleLanguage={onToggleLanguage}
        onExitPreview={() => setPreviewOpen(false)}
      />
    );
  }

  // =========================================================================
  // Action Handlers
  // =========================================================================

  const openNewProductModal = () => {
    setEditingProduct(null);
    setProductForm({
      categoryId: categories[0]?.id || 'cat_signature',
      nameAr: '',
      nameEn: '',
      descriptionAr: '',
      descriptionEn: '',
      price: '',
      largePrice: '',
      smallSizeLabel: '',
      largeSizeLabel: '',
      volumeMl: '',
      volumeApprox: false,
      imageUrl: '',
      isPlaceholderImage: true,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: false,
    });
    setProductModalOpen(true);
  };

  const openEditProductModal = (prod: MenuProduct) => {
    setEditingProduct(prod);
    setProductForm({
      categoryId: prod.categoryId,
      nameAr: prod.nameAr,
      nameEn: prod.nameEn,
      descriptionAr: prod.descriptionAr,
      descriptionEn: prod.descriptionEn,
      price: prod.price !== null ? String(prod.price) : '',
      largePrice:
        prod.largePrice !== null && prod.largePrice !== undefined ? String(prod.largePrice) : '',
      smallSizeLabel: prod.smallSizeLabel ?? '',
      largeSizeLabel: prod.largeSizeLabel ?? '',
      volumeMl: prod.volumeMl !== null ? String(prod.volumeMl) : '',
      volumeApprox: prod.volumeApprox,
      imageUrl: prod.imageUrl,
      isPlaceholderImage: prod.isPlaceholderImage,
      available: prod.available,
      visible: prod.visible,
      isApproved: prod.isApproved,
      needsNameReview: prod.needsNameReview,
      supportsModifiers: prod.supportsModifiers,
    });
    setProductModalOpen(true);
  };

  const handleProductImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('upload-product-img');
    try {
      const dataUrl = await compressImageFile(file);
      setProductForm((prev) => ({
        ...prev,
        imageUrl: dataUrl,
        isPlaceholderImage: false,
      }));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!productForm.nameAr.trim() || !productForm.nameEn.trim()) {
      showNotice('error', lang === 'ar' ? 'يرجى إدخال اسم المنتج بالعربية والإنجليزية.' : 'Please enter both Arabic and English names.');
      return;
    }
    const parsedPrice = productForm.price.trim() === '' ? null : Number(productForm.price);
    const parsedLargePrice =
      productForm.largePrice.trim() === '' ? null : Number(productForm.largePrice);
    const parsedVol = productForm.volumeMl.trim() === '' ? null : Number(productForm.volumeMl);
    if (
      (parsedPrice !== null && (Number.isNaN(parsedPrice) || parsedPrice < 0)) ||
      (parsedLargePrice !== null && (Number.isNaN(parsedLargePrice) || parsedLargePrice < 0))
    ) {
      showNotice('error', lang === 'ar' ? 'يرجى إدخال سعر صحيح.' : 'Please enter a valid price.');
      return;
    }

    setBusyAction('save-product');
    try {
      const catProds = products.filter((p) => p.categoryId === productForm.categoryId);
      const nextSort =
        catProds.length > 0 ? Math.max(...catProds.map((p) => p.sortOrder)) + 1 : 1;

      if (editingProduct) {
        await updateProduct(
          editingProduct.id,
          {
            categoryId: productForm.categoryId,
            nameAr: productForm.nameAr.trim(),
            nameEn: productForm.nameEn.trim(),
            descriptionAr: productForm.descriptionAr.trim(),
            descriptionEn: productForm.descriptionEn.trim(),
            price: parsedPrice,
            largePrice: parsedLargePrice,
            smallSizeLabel: productForm.smallSizeLabel.trim() || undefined,
            largeSizeLabel: productForm.largeSizeLabel.trim() || undefined,
            volumeMl: parsedVol,
            volumeApprox: productForm.volumeApprox,
            imageUrl: productForm.imageUrl,
            isPlaceholderImage: productForm.isPlaceholderImage || !productForm.imageUrl,
            available: productForm.available,
            visible: productForm.visible,
            isApproved: productForm.isApproved,
            needsNameReview: productForm.needsNameReview,
            supportsModifiers: productForm.supportsModifiers,
          },
          user.uid
        );
      } else {
        await createProduct(
          {
            categoryId: productForm.categoryId,
            nameAr: productForm.nameAr.trim(),
            nameEn: productForm.nameEn.trim(),
            descriptionAr: productForm.descriptionAr.trim(),
            descriptionEn: productForm.descriptionEn.trim(),
            price: parsedPrice,
            largePrice: parsedLargePrice,
            smallSizeLabel: productForm.smallSizeLabel.trim() || undefined,
            largeSizeLabel: productForm.largeSizeLabel.trim() || undefined,
            volumeMl: parsedVol,
            volumeApprox: productForm.volumeApprox,
            imageUrl: productForm.imageUrl,
            isPlaceholderImage: productForm.isPlaceholderImage || !productForm.imageUrl,
            available: productForm.available,
            visible: productForm.visible,
            isApproved: productForm.isApproved,
            needsNameReview: productForm.needsNameReview,
            supportsModifiers: productForm.supportsModifiers,
            sortOrder: nextSort,
          },
          user.uid
        );
      }
      setProductModalOpen(false);
      showNotice('success', lang === 'ar' ? 'تم حفظ المنتج في المسودة.' : 'Product saved to draft.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusyAction(null);
    }
  };

  const openNewCategoryModal = () => {
    setEditingCategory(null);
    setCategoryForm({
      nameAr: '',
      nameEn: '',
      subtitleAr: '',
      subtitleEn: '',
      imageUrl: '',
      visible: true,
    });
    setCategoryModalOpen(true);
  };

  const openEditCategoryModal = (cat: MenuCategory) => {
    setEditingCategory(cat);
    setCategoryForm({
      nameAr: formatCategoryName(cat.nameAr, 'ar'),
      nameEn: formatCategoryName(cat.nameEn, 'en'),
      subtitleAr: cat.subtitleAr,
      subtitleEn: cat.subtitleEn,
      imageUrl: cat.imageUrl,
      visible: cat.visible,
    });
    setCategoryModalOpen(true);
  };

  const handleCategoryImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('upload-cat-img');
    try {
      const dataUrl = await compressImageFile(file);
      setCategoryForm((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!categoryForm.nameAr.trim() || !categoryForm.nameEn.trim()) {
      showNotice('error', lang === 'ar' ? 'يرجى إدخال اسم القسم بالعربية والإنجليزية.' : 'Please enter category names.');
      return;
    }
    setBusyAction('save-category');
    try {
      if (editingCategory) {
        await updateCategory(
          editingCategory.id,
          {
            nameAr: categoryForm.nameAr.trim(),
            nameEn: categoryForm.nameEn.trim(),
            subtitleAr: categoryForm.subtitleAr.trim(),
            subtitleEn: categoryForm.subtitleEn.trim(),
            imageUrl: categoryForm.imageUrl,
            visible: categoryForm.visible,
          },
          user.uid
        );
      } else {
        const nextSort =
          categories.length > 0 ? Math.max(...categories.map((c) => c.sortOrder)) + 1 : 1;
        await createCategory(
          {
            nameAr: categoryForm.nameAr.trim(),
            nameEn: categoryForm.nameEn.trim(),
            subtitleAr: categoryForm.subtitleAr.trim(),
            subtitleEn: categoryForm.subtitleEn.trim(),
            imageUrl: categoryForm.imageUrl,
            visible: categoryForm.visible,
            sortOrder: nextSort,
          },
          user.uid
        );
      }
      setCategoryModalOpen(false);
      showNotice('success', lang === 'ar' ? 'تم حفظ القسم.' : 'Category saved.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusyAction(null);
    }
  };

  const openNewModifierModal = () => {
    setEditingModifier(null);
    setModifierForm({
      type: 'topping',
      nameAr: '',
      nameEn: '',
      price: String(defaultToppingPrice),
      imageUrl: '',
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
    });
    setModifierModalOpen(true);
  };

  const openEditModifierModal = (mod: MenuModifier) => {
    setEditingModifier(mod);
    setModifierForm({
      type: mod.type,
      nameAr: formatDisplayName(mod.nameAr),
      nameEn: formatDisplayName(mod.nameEn),
      price: mod.price !== null ? String(mod.price) : '',
      imageUrl: mod.imageUrl ?? '',
      productIds: mod.productIds,
      active: mod.active,
      isApproved: mod.isApproved,
    });
    setModifierModalOpen(true);
  };

  const handleModifierImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('upload-mod-img');
    try {
      const dataUrl = await compressImageFile(file);
      setModifierForm((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handleSaveModifier = async (e: FormEvent) => {
    e.preventDefault();
    if (!modifierForm.nameAr.trim() || !modifierForm.nameEn.trim()) {
      showNotice('error', lang === 'ar' ? 'يرجى إدخال الاسم بالعربية والإنجليزية.' : 'Please enter modifier names.');
      return;
    }
    const parsedPrice = modifierForm.price.trim() === '' ? null : Number(modifierForm.price);
    setBusyAction('save-modifier');
    try {
      if (editingModifier) {
        await updateModifier(
          editingModifier.id,
          {
            type: modifierForm.type,
            nameAr: modifierForm.nameAr.trim(),
            nameEn: modifierForm.nameEn.trim(),
            price: parsedPrice,
            imageUrl: modifierForm.imageUrl.trim(),
            productIds: modifierForm.productIds,
            active: modifierForm.active,
            isApproved: modifierForm.isApproved,
          },
          user.uid
        );
      } else {
        const nextSort =
          modifiers.length > 0 ? Math.max(...modifiers.map((m) => m.sortOrder)) + 1 : 1;
        await createModifier(
          {
            type: modifierForm.type,
            nameAr: modifierForm.nameAr.trim(),
            nameEn: modifierForm.nameEn.trim(),
            price: parsedPrice,
            imageUrl: modifierForm.imageUrl.trim(),
            productIds: modifierForm.productIds,
            active: modifierForm.active,
            isApproved: modifierForm.isApproved,
            sortOrder: nextSort,
          },
          user.uid
        );
      }
      setModifierModalOpen(false);
      showNotice('success', lang === 'ar' ? 'تم حفظ الإضافة / الخيار.' : 'Modifier saved.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async () => {
    setBusyAction('publish');
    try {
      await publishDraftToLive(categories, products, modifiers, settings, user.uid);
      showNotice('success', t(lang, 'publishSuccess'));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOrderStatusChange = async (
    orderId: string,
    status: OrderStatus,
    cancelDetails?: CancelOrderDetails
  ) => {
    setBusyOrderId(orderId);
    try {
      const { order: updated, auditEvent } = await updateAdminOrderStatus(
        orderId,
        status,
        cancelDetails
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      if (auditEvent) {
        setAuditLog((prev) => [auditEvent, ...prev.filter((e) => e.id !== auditEvent.id)]);
      }
      if (status === 'cancelled') {
        showNotice(
          'success',
          lang === 'ar'
            ? `تم إلغاء الطلب #${updated.orderNumber} وتوثيق السبب في السجل.`
            : `Order #${updated.orderNumber} cancelled and logged.`
        );
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const friendly =
        raw.includes('CANCELLATION_REASON_REQUIRED')
          ? lang === 'ar'
            ? 'يرجى تحديد سبب الإلغاء قبل تأكيد إلغاء الطلب.'
            : 'Please provide a cancellation reason before cancelling.'
          : raw || 'Status update failed';
      showNotice('error', friendly);
      throw err;
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRecordOrderRefund = async (
    orderId: string,
    payload: RecordOrderRefundPayload
  ) => {
    setBusyOrderId(orderId);
    try {
      const { order: updated, auditEvent } = await recordAdminOrderRefund(orderId, payload);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
      if (auditEvent) {
        setAuditLog((prev) => [auditEvent, ...prev.filter((e) => e.id !== auditEvent.id)]);
      }
      showNotice(
        'success',
        lang === 'ar'
          ? `تم تسجيل استرجاع ${payload.amount} ر.س (${payload.method === 'cash' ? 'كاش' : 'شبكة'}) على الطلب #${updated.orderNumber}.`
          : `Recorded ${payload.amount} SAR (${payload.method === 'cash' ? 'Cash' : 'Card'}) refund on order #${updated.orderNumber}.`
      );
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const friendly = raw.includes('ORDER_NOT_PAID')
        ? lang === 'ar'
          ? 'لا يمكن تسجيل استرجاع لطلب غير مدفوع.'
          : 'Cannot record a refund on an unpaid order.'
        : raw.includes('REFUND_EXCEEDS_ORDER_TOTAL')
        ? lang === 'ar'
          ? 'مبلغ الاسترجاع يتجاوز المبلغ المتبقي القابل للاسترجاع.'
          : 'Refund amount exceeds the remaining refundable balance.'
        : raw.includes('REFUND_REASON_REQUIRED')
        ? lang === 'ar'
          ? 'يرجى تحديد سبب الاسترجاع.'
          : 'Please specify a refund reason.'
        : raw || 'Refund failed';
      showNotice('error', friendly);
      throw err;
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      await deleteAdminOrder(orderId);
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleClearCompletedOrders = async () => {
    setBusyOrderId('clear-completed');
    try {
      await clearCompletedAdminOrders();
      setOrders((prev) =>
        prev.filter((o) => o.status !== 'completed' && o.status !== 'cancelled')
      );
      showNotice(
        'success',
        lang === 'ar' ? 'تم مسح الطلبات المكتملة.' : 'Completed orders cleared.'
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Clear failed');
    } finally {
      setBusyOrderId(null);
    }
  };

  const navItems: { id: AdminTab; label: string; icon: typeof Package; badgeCount?: number }[] = [
    {
      id: 'orders',
      label: lang === 'ar' ? 'الطلبات الواردة' : 'Incoming Orders',
      icon: BellRing,
      badgeCount: activeOrdersCount,
    },
    {
      id: 'sales',
      label: lang === 'ar' ? 'ملخص المبيعات' : 'Sales Summary',
      icon: BarChart3,
    },
    {
      id: 'audit',
      label: lang === 'ar' ? 'الإلغاءات والاسترجاعات' : 'Cancellations & Refunds',
      icon: RotateCcw,
      badgeCount: auditLog.length,
    },
    {
      id: 'loyalty',
      label: lang === 'ar' ? 'نظام الولاء' : 'Loyalty Program',
      icon: Award,
    },
    {
      id: 'promos',
      label: lang === 'ar' ? 'الإعلانات والعروض' : 'Offers & Ads',
      icon: Megaphone,
    },
    { id: 'products', label: t(lang, 'tabProducts'), icon: Package },
    { id: 'categories', label: t(lang, 'tabCategories'), icon: FolderKanban },
    { id: 'modifiers', label: t(lang, 'tabModifiers'), icon: Sliders },
    { id: 'qr', label: t(lang, 'tabQr'), icon: QrCode },
    { id: 'publish', label: t(lang, 'tabPublish'), icon: Layers },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#FAFAFA] flex flex-col lg:flex-row">
      {/* Sidebar Navigation — wraps cleanly on mobile/tablet so no tabs are ever horizontally clipped */}
      <aside className="lg:w-64 bg-white border-b lg:border-b-0 lg:border-e border-[#E6E6E8] shrink-0 no-print">
        <nav
          aria-label={t(lang, 'adminTitle')}
          className="p-3 sm:p-4 lg:p-5 flex flex-wrap lg:flex-col gap-1.5 sm:gap-2"
        >
          <div className="hidden lg:block pb-4 mb-2 border-b border-[#F0F0F2]">
            <div className="text-sm font-bold text-[#111113]">{t(lang, 'adminTitle')}</div>
            <div className="text-xs text-[#71717A] truncate mt-0.5" dir="ltr">
              @{user.username}
            </div>
          </div>

          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center justify-between gap-2 px-3 py-2 lg:px-3.5 lg:py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap lg:w-full ${
                  active
                    ? 'bg-[#111113] text-white'
                    : 'text-[#5C5C62] bg-[#FAFAFA] lg:bg-transparent border border-[#ECECEE] lg:border-transparent hover:bg-[#F3F3F5] hover:text-[#111113]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badgeCount !== undefined && item.badgeCount > 0 && (
                  <span
                    className={`font-mono-num text-xs font-bold px-2 py-0.5 rounded-md ${
                      active ? 'bg-white text-[#111113]' : 'bg-[#111113] text-white'
                    }`}
                  >
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}

          {!authStatus?.usesEnvCredentials && (
            <button
              type="button"
              onClick={() => {
                setPwdModalError(null);
                setCurrentPwdInput('');
                setNewPwdInput('');
                setConfirmNewPwdInput('');
                setPasswordModalOpen(true);
              }}
              className="lg:hidden inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium text-[#5C5C62] bg-[#FAFAFA] border border-[#ECECEE] hover:bg-[#F3F3F5] hover:text-[#111113] transition-colors cursor-pointer whitespace-nowrap"
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>{lang === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}</span>
            </button>
          )}

          <div className="hidden lg:block pt-4 mt-2 border-t border-[#F0F0F2] space-y-1.5">
            <div className="px-3.5 text-[11px] font-semibold text-[#71717A] mb-1">
              {lang === 'ar' ? 'روابط المنيو' : 'Menu Links'}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('menu')}
              className="w-full inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-[#5C5C62] hover:bg-[#F3F3F5] hover:text-[#111113] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'navMenu')}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('menu')}
              className="w-full inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium text-[#5C5C62] hover:bg-[#F3F3F5] hover:text-[#111113] transition-colors cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'navQr')}</span>
            </button>
          </div>

          <div className="hidden lg:block pt-4 mt-auto border-t border-[#F0F0F2] space-y-1">
            {!authStatus?.usesEnvCredentials && (
              <button
                type="button"
                onClick={() => {
                  setPwdModalError(null);
                  setCurrentPwdInput('');
                  setNewPwdInput('');
                  setConfirmNewPwdInput('');
                  setPasswordModalOpen(true);
                }}
                className="w-full inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#5C5C62] hover:bg-[#F4F4F5] hover:text-[#111113] transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>{lang === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => signOutAdmin()}
              className="w-full inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium text-[#5C5C62] hover:bg-[#F4F4F5] hover:text-[#111113] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'signOut')}</span>
            </button>
          </div>
        </nav>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6 ${
          printMenuOpen ? 'no-print' : ''
        }`}
      >
        {/* Top Publish Control Strip */}
        <div className="bg-white border border-[#E6E6E8] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
          <div className="flex items-start sm:items-center gap-3">
            {settings?.hasUnpublishedChanges ? (
              <AlertTriangle className="w-5 h-5 text-[#111113] shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-[#111113] shrink-0 mt-0.5 sm:mt-0" />
            )}
            <div>
              <div className="text-sm font-semibold text-[#111113]">
                {settings?.hasUnpublishedChanges
                  ? t(lang, 'unpublishedBanner')
                  : t(lang, 'publishedUpToDate')}
              </div>
              <div className="text-xs text-[#71717A] mt-0.5 tabular-nums">
                {t(lang, 'publishVersion')}: #{settings?.publishedVersion ?? 1}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPrintMenuOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#111113] text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>{lang === 'ar' ? 'طباعة المنيو' : 'Print Menu'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#D4D4D8] text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4" />
              <span>{t(lang, 'previewDraft')}</span>
            </button>

            <button
              type="button"
              disabled={busyAction === 'publish'}
              onClick={handlePublish}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>
                {busyAction === 'publish' ? t(lang, 'publishing') : t(lang, 'publishChanges')}
              </span>
            </button>
          </div>
        </div>

        {/* One-Time Backup Recovery Code Banner (shown right after setup / reset / password change) */}
        {freshRecoveryCode && (
          <div className="bg-white border-2 border-[#111113] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
            <div className="space-y-1">
              <div className="text-sm font-bold text-[#111113] flex items-center gap-2">
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>
                  {lang === 'ar'
                    ? 'احفظ رمز الاسترداد الاحتياطي الخاص بك'
                    : 'Save Your Backup Recovery Code'}
                </span>
              </div>
              <p className="text-xs text-[#5C5C62] leading-relaxed">
                {lang === 'ar'
                  ? 'احتفظ بهذا الرمز في الملاحظات؛ يتيح لك إعادة تعيين كلمة مرور الإدارة في أي وقت إذا نسيتها.'
                  : 'Keep this code in a safe place; it lets you reset your admin password anytime if forgotten.'}
              </p>
              <div
                dir="ltr"
                className="inline-block font-mono text-sm sm:text-base font-bold tracking-wider bg-[#F4F4F5] text-[#111113] px-3 py-1.5 rounded-lg mt-1 select-all"
              >
                {freshRecoveryCode}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(freshRecoveryCode);
                  setRecoveryCopied(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {recoveryCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {recoveryCopied
                    ? lang === 'ar'
                      ? 'تم النسخ'
                      : 'Copied'
                    : lang === 'ar'
                    ? 'نسخ الرمز'
                    : 'Copy Code'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setFreshRecoveryCode(null)}
                className="px-3 py-2 text-xs font-semibold text-[#5C5C62] hover:text-[#111113] border border-[#E6E6E8] rounded-lg cursor-pointer"
              >
                {lang === 'ar' ? 'حفظته' : 'Saved'}
              </button>
            </div>
          </div>
        )}

        {/* Inline Feedback Toast */}
        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-sm font-medium flex items-center justify-between gap-3 no-print ${
              feedback.type === 'success'
                ? 'bg-white border-[#111113] text-[#111113]'
                : 'bg-[#111113] border-[#111113] text-white'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label={t(lang, 'close')}
              title={t(lang, 'close')}
              className="cursor-pointer opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* One-Click Sync Banner if Firestore still holds pre-sheet draft items */}
        {hasLegacyDraftCatalog && (
          <div className="bg-white border border-[#111113] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
            <div>
              <div className="text-sm font-bold text-[#111113]">
                {t(lang, 'syncNewMenuTitle')}
              </div>
              <p className="text-xs text-[#5C5C62] mt-1 leading-relaxed">
                {t(lang, 'syncNewMenuDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={busyAction === 'sync-official'}
              onClick={async () => {
                setBusyAction('sync-official');
                try {
                  await restoreFactoryDefaults(settings, user.uid);
                  showNotice(
                    'success',
                    lang === 'ar'
                      ? 'تم تحديث قاعدة البيانات بالمنيو الرسمي والصوصات العشرة ونشرها تلقائياً.'
                      : 'Database updated and published with the confirmed menu & 10 house sauces.'
                  );
                } catch (err) {
                  showNotice('error', err instanceof Error ? err.message : 'Sync failed');
                } finally {
                  setBusyAction(null);
                }
              }}
              className="px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {busyAction === 'sync-official' ? '...' : t(lang, 'syncNewMenuBtn')}
            </button>
          </div>
        )}

        {/* Live New-Order Alert Banner when viewing another tab */}
        {newOrdersCount > 0 && activeTab !== 'orders' && (
          <div className="bg-[#111113] text-white rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
              <BellRing className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'ar'
                  ? `لديك ${newOrdersCount} ${newOrdersCount === 1 ? 'طلب جديد' : 'طلبات جديدة'} بانتظار التحضير`
                  : `You have ${newOrdersCount} new ${newOrdersCount === 1 ? 'order' : 'orders'} waiting`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className="px-3.5 py-1.5 bg-white text-[#111113] text-xs font-bold rounded-lg hover:bg-[#F4F4F5] transition-colors cursor-pointer whitespace-nowrap"
            >
              {lang === 'ar' ? 'عرض الطلبات' : 'View Orders'}
            </button>
          </div>
        )}

        {/* TAB 0: INCOMING ORDERS */}
        {activeTab === 'orders' && (
          <>
            <AdminOrdersPanel
              lang={lang}
              orders={orders}
              loading={ordersLoading}
              errorMessage={ordersError}
              ephemeralStorage={ephemeralStorage}
              soundEnabled={soundEnabled}
              autoPrintEnabled={autoPrintEnabled}
              autoPrintSaving={autoPrintSaving}
              pendingPrintOrders={pendingPrintOrders}
              busyOrderId={busyOrderId}
              onToggleSound={() => {
                unlockAudioAlerts();
                setSoundEnabled((prev) => {
                  const next = !prev;
                  if (next) playAdminNewOrderBell();
                  return next;
                });
              }}
              onToggleAutoPrint={() => void handleToggleAutoPrint()}
              onPreviewReceipt={(order) => setPreviewReceiptOrder(order)}
              onPrintReceipt={(order) => void handlePrintThermalOrder(order, false)}
              onDismissPendingPrint={(orderId) =>
                setPendingPrintOrders((prev) => prev.filter((o) => o.id !== orderId))
              }
              onTestBell={() => {
                unlockAudioAlerts();
                playAdminNewOrderBell();
              }}
              onOpenSales={() => setActiveTab('sales')}
              onOpenAuditLog={() => setActiveTab('audit')}
              onOpenManualOrder={() => setManualOrderOpen(true)}
              onRefresh={() => void loadOrders(false)}
              onChangeStatus={handleOrderStatusChange}
              onRecordRefund={handleRecordOrderRefund}
              onDeleteOrder={handleDeleteOrder}
              onClearCompleted={handleClearCompletedOrders}
            />

            <AdminManualOrderModal
              open={manualOrderOpen}
              lang={lang}
              categories={
                publishedCategories && publishedCategories.length > 0
                  ? publishedCategories
                  : categories
              }
              products={
                publishedProducts && publishedProducts.length > 0 ? publishedProducts : products
              }
              modifiers={
                publishedModifiers && publishedModifiers.length > 0 ? publishedModifiers : modifiers
              }
              defaultToppingPrice={
                publishedSettings?.defaultToppingPrice ?? settings?.defaultToppingPrice ?? 3
              }
              promoBoard={publishedSettings?.promoBoard ?? settings?.promoBoard}
              onClose={() => setManualOrderOpen(false)}
              onOrderCreated={({ order, loyaltyMemberCreated }) => {
                if (seenOrderIdsRef.current) {
                  seenOrderIdsRef.current.add(order.id);
                } else {
                  seenOrderIdsRef.current = new Set([order.id]);
                }
                autoPrintedOrderIdsRef.current.add(order.id);
                setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
                if (autoPrintEnabledRef.current) {
                  void handlePrintThermalOrder(order, true);
                }
                const loyaltyNote = loyaltyMemberCreated
                  ? lang === 'ar'
                    ? ' · تم إنشاء عضو ولاء جديد تلقائياً'
                    : ' · New loyalty member created'
                  : (order.loyaltyRedeemedFreeCups ?? 0) > 0
                  ? lang === 'ar'
                    ? ' · تم تطبيق قيشا سيجنتشر المجاني'
                    : " · Free GEESHA'S SIGNATURE applied"
                  : '';
                showNotice(
                  'success',
                  lang === 'ar'
                    ? `تم تسجيل الطلب اليدوي #${order.orderNumber} بنجاح${loyaltyNote}.`
                    : `Manual order #${order.orderNumber} created${loyaltyNote}.`
                );
              }}
            />

            <ThermalReceiptPreviewModal
              order={previewReceiptOrder}
              lang={lang}
              settings={settings ?? publishedSettings ?? null}
              onClose={() => setPreviewReceiptOrder(null)}
              onPrinted={(orderId) =>
                setPendingPrintOrders((prev) => prev.filter((o) => o.id !== orderId))
              }
            />
          </>
        )}

        {/* TAB 0.5: DAILY SALES SUMMARY */}
        {activeTab === 'sales' && (
          <AdminSalesSummary
            lang={lang}
            orders={orders}
            loading={ordersLoading}
            onRefresh={() => void loadOrders(false)}
            onOpenAuditLog={() => setActiveTab('audit')}
          />
        )}

        {/* TAB 0.6: CANCELLATIONS & REFUNDS AUDIT LOG */}
        {activeTab === 'audit' && (
          <AdminAuditLogPanel
            lang={lang}
            auditLog={auditLog}
            orders={orders}
            loading={ordersLoading}
            onRefresh={() => void loadOrders(false)}
          />
        )}

        {/* TAB 0.75: SIGNATURE CUP LOYALTY (TAWKED) */}
        {activeTab === 'loyalty' && <AdminLoyaltyPanel lang={lang} />}

        {/* TAB 0.85: PROMOTIONAL BOARD & ANNOUNCEMENTS */}
        {activeTab === 'promos' && (
          <AdminPromoPanel
            lang={lang}
            promoBoard={settings?.promoBoard}
            categories={categories}
            products={products}
            defaultToppingPrice={settings?.defaultToppingPrice ?? 3}
          />
        )}

        {/* Pending Review Alert */}
        {pendingItemsCount > 0 && (activeTab === 'products' || activeTab === 'modifiers') && (
          <div className="bg-[#F4F4F5] border border-[#D4D4D8] rounded-xl px-4 py-3.5 flex items-start gap-3 no-print">
            <AlertTriangle className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-[#111113]">
              <span className="font-semibold">
                {t(lang, 'pendingReviewTitle')} ({pendingItemsCount}):{' '}
              </span>
              <span className="text-[#5C5C62]">{t(lang, 'pendingReviewDesc')}</span>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 1: PRODUCTS MANAGEMENT */}
        {/* ================================================================= */}
        {activeTab === 'products' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-60">
                  <Search className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder={t(lang, 'searchPlaceholder')}
                    className="w-full ps-9 pe-3 py-2 text-sm bg-white border border-[#E6E6E8] rounded-lg focus:outline-none focus:border-[#111113]"
                  />
                </div>
                <select
                  value={productCatFilter}
                  onChange={(e) => setProductCatFilter(e.target.value)}
                  className="px-3 py-2 text-sm bg-white border border-[#E6E6E8] rounded-lg focus:outline-none focus:border-[#111113]"
                >
                  <option value="all">{t(lang, 'allCategories')}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatCategoryName(lang === 'ar' ? c.nameAr : c.nameEn, lang)}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-[#5C5C62] font-medium tabular-nums px-1">
                  {lang === 'ar'
                    ? `عرض ${filteredProducts.length} من أصل ${products.length} منتج`
                    : `Showing ${filteredProducts.length} of ${products.length} items`}
                </span>
              </div>

              <button
                type="button"
                onClick={openNewProductModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'addProduct')}</span>
              </button>
            </div>

            <div className="bg-white border border-[#E6E6E8] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E6E6E8] bg-[#FAFAFA] text-xs text-[#5C5C62]">
                      <th className="py-3 px-4 text-start font-semibold">{t(lang, 'tabProducts')}</th>
                      <th className="py-3 px-3 text-start font-semibold">{t(lang, 'fieldCategory')}</th>
                      <th className="py-3 px-3 text-start font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <span>{lang === 'ar' ? 'السعر' : 'Price'}</span>
                          <SaudiRiyalSymbol className="h-[0.95em] w-auto" />
                        </span>
                      </th>
                      <th className="py-3 px-3 text-start font-semibold">
                        {lang === 'ar' ? 'الحجم / الكمية' : 'Size / Portion'}
                      </th>
                      <th className="py-3 px-3 text-start font-semibold">{t(lang, 'available')}</th>
                      <th className="py-3 px-3 text-start font-semibold">{t(lang, 'approved')}</th>
                      <th className="py-3 px-4 text-end font-semibold"> </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F0F2]">
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 px-4 text-center space-y-2">
                          <div className="text-sm font-semibold text-[#111113]">
                            {lang === 'ar'
                              ? 'لا توجد منتجات مطابقة للبحث أو القسم المحدد'
                              : 'No products match the selected filter or search'}
                          </div>
                          {(productSearch.trim() || productCatFilter !== 'all') && (
                            <button
                              type="button"
                              onClick={() => {
                                setProductSearch('');
                                setProductCatFilter('all');
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#FAFAFA] hover:bg-[#111113] hover:text-white text-[#111113] border border-[#E6E6E8] hover:border-[#111113] rounded-lg transition-colors cursor-pointer"
                            >
                              {lang === 'ar' ? 'عرض جميع المنتجات' : 'Show All Products'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map((prod) => {
                        const cat = categories.find((c) => c.id === prod.categoryId);
                        const sameCatProds = products
                          .filter((p) => p.categoryId === prod.categoryId)
                          .sort((a, b) => a.sortOrder - b.sortOrder);
                        const idxInCat = sameCatProds.findIndex((p) => p.id === prod.id);
                        const hasDualSize =
                          prod.price !== null &&
                          prod.largePrice !== null &&
                          prod.largePrice !== undefined;
                        const portionText = hasDualSize
                          ? `${formatFoodSizeLabel(
                              prod.id,
                              'small',
                              prod.smallSizeLabel,
                              lang
                            )} / ${formatFoodSizeLabel(
                              prod.id,
                              'large',
                              prod.largeSizeLabel,
                              lang
                            )}`
                          : formatProductPortion(prod, lang) || '—';

                        return (
                          <tr key={prod.id} className="hover:bg-[#FAFAFA] transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-12 h-10 rounded-md overflow-hidden border border-[#E6E6E8] shrink-0">
                                  <ProductImage
                                    src={prod.imageUrl}
                                    alt={formatDisplayName(prod.nameAr)}
                                    isPlaceholder={prod.isPlaceholderImage}
                                    lang={lang}
                                    compact
                                    className="w-full h-full"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#111113]">
                                    {prod.id === SIGNATURE_PRODUCT_ID
                                      ? SIGNATURE_BILINGUAL_TITLE
                                      : formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}
                                  </div>
                                  <div className="text-xs text-[#71717A] truncate">
                                    {prod.id === SIGNATURE_PRODUCT_ID
                                      ? formatProductPortion(prod, lang)
                                      : formatDisplayName(lang === 'ar' ? prod.nameEn : prod.nameAr)}
                                    {prod.needsNameReview && (
                                      <span className="text-[#111113] font-medium ms-1.5">
                                        · {t(lang, 'fieldNeedsNameReview')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-xs text-[#5C5C62] whitespace-nowrap">
                              {cat
                                ? cat.id === 'cat_signature'
                                  ? SIGNATURE_BILINGUAL_TITLE
                                  : formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)
                                : '—'}
                            </td>
                            <td className="py-3 px-3 font-mono-num font-semibold text-[#111113] whitespace-nowrap">
                              {prod.price !== null ? (
                                (() => {
                                  const activePromoBoard =
                                    settings?.promoBoard ?? publishedSettings?.promoBoard;
                                  const smallPricing = resolveItemPricing(
                                    prod.price,
                                    activePromoBoard,
                                    { isSignatureCup: prod.id === SIGNATURE_PRODUCT_ID }
                                  );
                                  const largePricing = hasDualSize
                                    ? resolveItemPricing(prod.largePrice!, activePromoBoard, {
                                        isSignatureCup: false,
                                      })
                                    : null;

                                  if (largePricing) {
                                    return (
                                      <div className="inline-flex items-baseline flex-wrap gap-1.5">
                                        <span className="inline-flex items-baseline gap-1">
                                          {smallPricing.isDiscounted && (
                                            <bdi
                                              dir="ltr"
                                              className="text-xs sm:text-sm font-bold text-red-600 line-through decoration-red-600 decoration-2"
                                            >
                                              {formatSar(smallPricing.originalPrice)}
                                            </bdi>
                                          )}
                                          <bdi dir="ltr" className="text-sm font-bold text-[#111113]">
                                            {formatSar(smallPricing.finalPrice)}
                                          </bdi>
                                        </span>
                                        <span className="text-[#71717A]" aria-hidden="true">
                                          /
                                        </span>
                                        <span className="inline-flex items-baseline gap-1">
                                          {largePricing.isDiscounted && (
                                            <bdi
                                              dir="ltr"
                                              className="text-xs sm:text-sm font-bold text-red-600 line-through decoration-red-600 decoration-2"
                                            >
                                              {formatSar(largePricing.originalPrice)}
                                            </bdi>
                                          )}
                                          <bdi dir="ltr" className="text-sm font-bold text-[#111113]">
                                            {formatSar(largePricing.finalPrice)}
                                          </bdi>
                                        </span>
                                        <SaudiRiyalSymbol className="h-[0.9em] w-auto text-[#5C5C62]" />
                                      </div>
                                    );
                                  }

                                  return (
                                    <span className="inline-flex items-baseline gap-1.5">
                                      {smallPricing.isDiscounted && (
                                        <bdi
                                          dir="ltr"
                                          className="text-xs sm:text-sm font-bold text-red-600 line-through decoration-red-600 decoration-2"
                                        >
                                          {formatSar(smallPricing.originalPrice)}
                                        </bdi>
                                      )}
                                      <span className="inline-flex items-center gap-1">
                                        <bdi dir="ltr" className="text-sm font-bold text-[#111113]">
                                          {formatSar(smallPricing.finalPrice)}
                                        </bdi>
                                        <SaudiRiyalSymbol className="h-[0.9em] w-auto text-[#5C5C62]" />
                                      </span>
                                    </span>
                                  );
                                })()
                              ) : (
                                t(lang, 'priceUnspecified')
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono-num text-xs text-[#5C5C62] whitespace-nowrap">
                              {portionText}
                            </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                updateProduct(prod.id, { available: !prod.available }, user.uid)
                              }
                              className={`text-xs font-semibold cursor-pointer ${
                                prod.available ? 'text-[#111113]' : 'text-[#71717A] line-through'
                              }`}
                            >
                              {prod.available ? t(lang, 'available') : t(lang, 'unavailable')}
                            </button>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                updateProduct(
                                  prod.id,
                                  { isApproved: !prod.isApproved },
                                  user.uid
                                )
                              }
                              className={`text-xs font-semibold cursor-pointer ${
                                prod.isApproved ? 'text-[#111113]' : 'text-[#71717A]'
                              }`}
                            >
                              {prod.isApproved ? t(lang, 'approved') : t(lang, 'pendingApproval')}
                            </button>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`${t(lang, 'moveUp')}: ${formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}`}
                                title={t(lang, 'moveUp')}
                                disabled={idxInCat <= 0}
                                onClick={() =>
                                  swapProductOrder(prod, sameCatProds[idxInCat - 1], user.uid)
                                }
                                className="p-1.5 text-[#5C5C62] hover:text-[#111113] disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`${t(lang, 'moveDown')}: ${formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}`}
                                title={t(lang, 'moveDown')}
                                disabled={idxInCat >= sameCatProds.length - 1}
                                onClick={() =>
                                  swapProductOrder(prod, sameCatProds[idxInCat + 1], user.uid)
                                }
                                className="p-1.5 text-[#5C5C62] hover:text-[#111113] disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`${prod.visible ? (lang === 'ar' ? 'إخفاء المنتج' : 'Hide product') : (lang === 'ar' ? 'إظهار المنتج' : 'Show product')}: ${formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}`}
                                title={prod.visible ? t(lang, 'visibleLabel') : t(lang, 'hiddenLabel')}
                                onClick={() =>
                                  updateProduct(prod.id, { visible: !prod.visible }, user.uid)
                                }
                                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                              >
                                {prod.visible ? (
                                  <Eye className="w-4 h-4" />
                                ) : (
                                  <EyeOff className="w-4 h-4 text-[#A1A1AA]" />
                                )}
                              </button>
                              <button
                                type="button"
                                aria-label={`${t(lang, 'editProduct')}: ${formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}`}
                                title={t(lang, 'editProduct')}
                                onClick={() => openEditProductModal(prod)}
                                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`${t(lang, 'deleteProduct')}: ${formatDisplayName(lang === 'ar' ? prod.nameAr : prod.nameEn)}`}
                                title={t(lang, 'deleteProduct')}
                                onClick={() =>
                                  setConfirmDialog({
                                    title: t(lang, 'deleteProduct'),
                                    message: t(lang, 'confirmDeleteProductMsg'),
                                    onConfirm: async () => {
                                      await deleteProduct(prod.id, user.uid);
                                      showNotice(
                                        'success',
                                        lang === 'ar' ? 'تم حذف المنتج.' : 'Product deleted.'
                                      );
                                    },
                                  })
                                }
                                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: CATEGORIES MANAGEMENT */}
        {/* ================================================================= */}
        {activeTab === 'categories' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-[#111113]">{t(lang, 'tabCategories')}</h2>
              <button
                type="button"
                onClick={openNewCategoryModal}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'addCategory')}</span>
              </button>
            </div>

            <div className="bg-white border border-[#E6E6E8] rounded-xl divide-y divide-[#F0F0F2]">
              {categories.map((cat, idx) => {
                const isToppingsCat = cat.id === 'cat_toppings';
                const count = isToppingsCat
                  ? modifiers.filter((m) => m.type === 'topping').length
                  : products.filter((p) => p.categoryId === cat.id).length;
                const countUnit = isToppingsCat
                  ? lang === 'ar'
                    ? count >= 3 && count <= 10
                      ? 'صلصات'
                      : 'صلصة'
                    : count === 1
                    ? 'sauce'
                    : 'sauces'
                  : lang === 'ar'
                  ? count >= 3 && count <= 10
                    ? 'منتجات'
                    : 'منتج'
                  : count === 1
                  ? 'item'
                  : 'items';
                return (
                  <div
                    key={cat.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FAFAFA]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num text-xs text-[#71717A] w-6">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[#111113]">
                          {formatCategoryName(cat.nameAr, 'ar')}{' '}
                          <span className="text-[#71717A] font-display font-normal">
                            / {formatCategoryName(cat.nameEn, 'en')}
                          </span>
                        </div>
                        <div className="text-xs text-[#5C5C62] mt-0.5">
                          <span className="tabular-nums">
                            {count} {countUnit}
                          </span>
                          {' · '}
                          <span className={cat.visible ? 'text-[#111113] font-medium' : 'text-[#71717A]'}>
                            {cat.visible ? t(lang, 'visibleLabel') : t(lang, 'hiddenLabel')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label={`${t(lang, 'moveUp')}: ${formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}`}
                        title={t(lang, 'moveUp')}
                        onClick={() => swapCategoryOrder(cat, categories[idx - 1], user.uid)}
                        className="p-2 text-[#5C5C62] hover:text-[#111113] disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === categories.length - 1}
                        aria-label={`${t(lang, 'moveDown')}: ${formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}`}
                        title={t(lang, 'moveDown')}
                        onClick={() => swapCategoryOrder(cat, categories[idx + 1], user.uid)}
                        className="p-2 text-[#5C5C62] hover:text-[#111113] disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${cat.visible ? (lang === 'ar' ? 'إخفاء القسم' : 'Hide category') : (lang === 'ar' ? 'إظهار القسم' : 'Show category')}: ${formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}`}
                        title={cat.visible ? t(lang, 'visibleLabel') : t(lang, 'hiddenLabel')}
                        onClick={() =>
                          updateCategory(cat.id, { visible: !cat.visible }, user.uid)
                        }
                        className="p-2 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                      >
                        {cat.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        aria-label={`${t(lang, 'editCategory')}: ${formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}`}
                        title={t(lang, 'editCategory')}
                        onClick={() => openEditCategoryModal(cat)}
                        className="p-2 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${t(lang, 'deleteCategory')}: ${formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}`}
                        title={t(lang, 'deleteCategory')}
                        onClick={() => {
                          if (count > 0) {
                            showNotice('error', t(lang, 'categoryHasProductsError'));
                            return;
                          }
                          setConfirmDialog({
                            title: t(lang, 'deleteCategory'),
                            message: t(lang, 'confirmDeleteCategoryMsg'),
                            onConfirm: async () => {
                              await deleteCategory(cat.id, user.uid);
                              showNotice(
                                'success',
                                lang === 'ar' ? 'تم حذف القسم.' : 'Category deleted.'
                              );
                            },
                          });
                        }}
                        className="p-2 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: MODIFIERS (FLAVORS, TOPPINGS & EXTRAS, OPTIONS) */}
        {/* ================================================================= */}
        {activeTab === 'modifiers' && (
          <div className="space-y-5">
            {/* Standard Topping Price Setting */}
            <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-[#111113]">
                  {t(lang, 'defaultToppingPriceLabel')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={toppingPriceInput || String(defaultToppingPrice)}
                    onChange={(e) => setToppingPriceInput(e.target.value)}
                    className="w-28 px-3 py-2 text-sm font-mono-num bg-[#FAFAFA] border border-[#E6E6E8] rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const val = Number(toppingPriceInput || defaultToppingPrice);
                      await updateDefaultToppingPrice(val, user.uid);
                      showNotice('success', lang === 'ar' ? 'تم تحديث سعر الإضافة.' : 'Topping price updated.');
                    }}
                    className="px-4 py-2 bg-[#111113] text-white text-xs font-semibold rounded-lg hover:bg-[#27272A] cursor-pointer"
                  >
                    {t(lang, 'save')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={openNewModifierModal}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'addModifier')}</span>
              </button>
            </div>

            {/* Type filter segmented buttons */}
            <div className="flex items-center gap-1.5">
              {(['all', 'flavor', 'topping', 'option'] as const).map((typeKey) => (
                <button
                  key={typeKey}
                  type="button"
                  onClick={() => setModifierTypeFilter(typeKey)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    modifierTypeFilter === typeKey
                      ? 'bg-[#111113] text-white'
                      : 'bg-white border border-[#E6E6E8] text-[#5C5C62] hover:text-[#111113]'
                  }`}
                >
                  {typeKey === 'all'
                    ? t(lang, 'allCategories')
                    : typeKey === 'flavor'
                    ? t(lang, 'modifierTypeFlavor')
                    : typeKey === 'topping'
                    ? t(lang, 'modifierTypeTopping')
                    : t(lang, 'modifierTypeOption')}
                </button>
              ))}
            </div>

            <div className="bg-white border border-[#E6E6E8] rounded-xl divide-y divide-[#F0F0F2]">
              {filteredModifiers.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#5C5C62]">
                  {t(lang, 'noModifiersYet')}
                </div>
              ) : (
                filteredModifiers.map((mod) => {
                  const linkedNames = mod.productIds
                    .map((pid) => {
                      const p = products.find((item) => item.id === pid);
                      return p
                        ? formatDisplayName(lang === 'ar' ? p.nameAr : p.nameEn)
                        : null;
                    })
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <div
                      key={mod.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FAFAFA]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#111113]">
                          {formatDisplayName(mod.nameAr)}{' '}
                          <span className="text-[#71717A] font-display font-normal">
                            / {formatDisplayName(mod.nameEn)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5C62] mt-1">
                          <span>
                            {mod.type === 'flavor'
                              ? t(lang, 'modifierTypeFlavor')
                              : mod.type === 'topping'
                              ? t(lang, 'modifierTypeTopping')
                              : t(lang, 'modifierTypeOption')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num font-semibold text-[#111113]">
                            {mod.price !== null ? (
                              (() => {
                                const mp = resolveItemPricing(
                                  mod.price,
                                  settings?.promoBoard ?? publishedSettings?.promoBoard
                                );
                                return (
                                  <span className="inline-flex items-baseline gap-1.5">
                                    {mp.isDiscounted && (
                                      <bdi
                                        dir="ltr"
                                        className="text-xs font-bold text-red-600 line-through decoration-red-600 decoration-2"
                                      >
                                        {formatSar(mp.originalPrice)}
                                      </bdi>
                                    )}
                                    <span className="inline-flex items-center gap-1">
                                      <bdi dir="ltr">{formatSar(mp.finalPrice)}</bdi>
                                      <SaudiRiyalSymbol className="h-[0.95em] w-auto text-[#5C5C62]" />
                                    </span>
                                  </span>
                                );
                              })()
                            ) : (
                              t(lang, 'priceUnspecified')
                            )}
                          </span>
                          {linkedNames && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{linkedNames}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            updateModifier(mod.id, { active: !mod.active }, user.uid)
                          }
                          className={`text-xs font-semibold cursor-pointer ${
                            mod.active ? 'text-[#111113]' : 'text-[#71717A] line-through'
                          }`}
                        >
                          {mod.active ? t(lang, 'active') : t(lang, 'inactive')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateModifier(mod.id, { isApproved: !mod.isApproved }, user.uid)
                          }
                          className={`text-xs font-semibold cursor-pointer ${
                            mod.isApproved ? 'text-[#111113]' : 'text-[#71717A]'
                          }`}
                        >
                          {mod.isApproved ? t(lang, 'approved') : t(lang, 'pendingApproval')}
                        </button>
                        <button
                          type="button"
                          aria-label={`${t(lang, 'editModifier')}: ${formatDisplayName(lang === 'ar' ? mod.nameAr : mod.nameEn)}`}
                          title={t(lang, 'editModifier')}
                          onClick={() => openEditModifierModal(mod)}
                          className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`${t(lang, 'deleteModifier')}: ${formatDisplayName(lang === 'ar' ? mod.nameAr : mod.nameEn)}`}
                          title={t(lang, 'deleteModifier')}
                          onClick={() =>
                            setConfirmDialog({
                              title: t(lang, 'deleteModifier'),
                              message: t(lang, 'confirmDeleteModifierMsg'),
                              onConfirm: async () => {
                                await deleteModifier(mod.id, user.uid);
                                showNotice(
                                  'success',
                                  lang === 'ar' ? 'تم حذف الخيار.' : 'Modifier deleted.'
                                );
                              },
                            })
                          }
                          className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: QR MENU & PRINT STUDIO */}
        {/* ================================================================= */}
        {activeTab === 'qr' && (
          <QrStudioPanel lang={lang} onOpenQrMenu={() => onNavigate('menu')} />
        )}

        {/* ================================================================= */}
        {/* TAB 5: PUBLISH & DATA RESTORE */}
        {/* ================================================================= */}
        {activeTab === 'publish' && (
          <div className="space-y-6">
            <h2 className="text-xl font-bold text-[#111113]">
              {t(lang, 'publishCenterTitle')}
            </h2>

            {/* Clean Catalog Metrics: Draft vs Live Published Comparison */}
            {(() => {
              const draftApprovedCount = products.filter((p) => p.isApproved && p.visible).length;
              const liveCount =
                typeof publishedProductsCount === 'number'
                  ? publishedProductsCount
                  : draftApprovedCount;
              const countsDiffer = liveCount !== draftApprovedCount;
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#E6E6E8] rounded-xl p-4">
                      <div className="text-xs text-[#5C5C62]">
                        {lang === 'ar' ? 'منتجات المسودة (المعتمدة)' : 'Draft Approved Items'}
                      </div>
                      <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
                        {draftApprovedCount}
                        <span className="text-xs font-normal text-[#71717A] ms-1.5">
                          / {products.length}
                        </span>
                      </div>
                    </div>
                    <div
                      className={`rounded-xl p-4 border ${
                        countsDiffer
                          ? 'bg-amber-50/70 border-amber-300'
                          : 'bg-emerald-50/60 border-emerald-200'
                      }`}
                    >
                      <div className="text-xs text-[#3F3F46]">
                        {lang === 'ar'
                          ? 'المنشور للعملاء حالياً'
                          : 'Currently Live to Customers'}
                      </div>
                      <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
                        {liveCount}
                      </div>
                      <div className="text-[11px] font-medium text-[#5C5C62] mt-0.5">
                        {countsDiffer
                          ? lang === 'ar'
                            ? 'يوجد فرق — اضغط «نشر المنيو» للتحديث'
                            : 'Differs from draft — Publish to sync'
                          : lang === 'ar'
                          ? 'متطابق مع المسودة ✓'
                          : 'Synced with draft ✓'}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E6E6E8] rounded-xl p-4">
                      <div className="text-xs text-[#5C5C62]">{t(lang, 'totalCategories')}</div>
                      <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
                        {categories.length}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E6E6E8] rounded-xl p-4">
                      <div className="text-xs text-[#5C5C62]">{t(lang, 'activeModifiers')}</div>
                      <div className="font-mono-num text-2xl font-bold text-[#111113] mt-1">
                        {modifiers.filter((m) => m.active && m.isApproved).length}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Store Contact, Location, Working Hours & Social Info */}
            <form
              onSubmit={handleSaveStoreInfo}
              className="bg-white border border-[#E6E6E8] rounded-xl p-6 space-y-4"
            >
              <div>
                <h3 className="text-base font-bold text-[#111113]">
                  {lang === 'ar'
                    ? 'بيانات التواصل والموقع وساعات العمل'
                    : 'Contact, Location, Working Hours & Social'}
                </h3>
                <p className="text-xs text-[#5C5C62] mt-1">
                  {lang === 'ar'
                    ? 'تظهر هذه البيانات للعملاء في أسفل المنيو للتواصل المباشر أو الاستفسار عن الحساسية الغذائية.'
                    : 'Shown at the bottom of the customer menu for direct contact, directions, and allergy inquiries.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'رقم الهاتف للاتصال' : 'Contact Phone'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    maxLength={30}
                    placeholder="05XXXXXXXX"
                    value={storeInfoForm.contactPhone}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, contactPhone: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'رقم الواتساب' : 'WhatsApp Number'}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    maxLength={30}
                    placeholder="05XXXXXXXX"
                    value={storeInfoForm.whatsappNumber}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'موقع الفود ترك (بالعربية)' : 'Location (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder="مثال: الرياض — حي الملقا، طريق أنس بن مالك"
                    value={storeInfoForm.locationAr}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, locationAr: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'موقع الفود ترك (بالإنجليزية)' : 'Location (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={160}
                    placeholder="e.g. Riyadh — Al Malqa District"
                    value={storeInfoForm.locationEn}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, locationEn: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'رابط خرائط قوقل (Google Maps)' : 'Google Maps Link'}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    maxLength={300}
                    placeholder="https://maps.app.goo.gl/..."
                    value={storeInfoForm.mapsUrl}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, mapsUrl: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'ساعات العمل (بالعربية)' : 'Working Hours (Arabic)'}
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    placeholder="يوميًا 4:30 عصرًا – 6:30 صباحًا"
                    value={storeInfoForm.workingHoursAr}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, workingHoursAr: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'ساعات العمل (بالإنجليزية)' : 'Working Hours (English)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={140}
                    placeholder="Daily 4:30 PM – 6:30 AM"
                    value={storeInfoForm.workingHoursEn}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, workingHoursEn: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    Instagram
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={60}
                    placeholder="geeshasbite"
                    value={storeInfoForm.instagramHandle}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, instagramHandle: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    TikTok
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={60}
                    placeholder="geeshasbite"
                    value={storeInfoForm.tiktokHandle}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, tiktokHandle: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    Snapchat
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={60}
                    placeholder="geeshasbite"
                    value={storeInfoForm.snapchatHandle}
                    onChange={(e) =>
                      setStoreInfoForm((prev) => ({ ...prev, snapchatHandle: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={busyAction === 'save-store-info'}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {busyAction === 'save-store-info'
                      ? t(lang, 'saving')
                      : lang === 'ar'
                      ? 'حفظ بيانات التواصل'
                      : 'Save Store Info'}
                  </span>
                </button>
              </div>
            </form>

            {/* 80mm Thermal Receipt Auto-Print Settings */}
            <div className="bg-white border border-[#E6E6E8] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <Printer className="w-4 h-4 text-[#111113]" />
                    <h3 className="text-sm font-bold text-[#111113]">
                      {lang === 'ar'
                        ? 'الطباعة التلقائية للفاتورة الحرارية (80 مم)'
                        : 'Auto-Print 80mm Thermal Receipt'}
                    </h3>
                  </div>
                  <p className="text-xs text-[#5C5C62] leading-relaxed">
                    {lang === 'ar'
                      ? 'عند التفعيل، تُطبع فاتورة الكاشير الحرارية بعرض 80 مم تلقائياً فور وصول أي طلب جديد (إلكتروني أو يدوي). وعند الإيقاف تتوقف الطباعة التلقائية تماماً ويبقى زر «طباعة الفاتورة» اليدوي متاحاً في بطاقة كل طلب.'
                      : 'When enabled, an 80mm thermal receipt triggers automatically for every new online or manual cashier order. When disabled, automatic printing stops completely while the manual Print Receipt button remains available on every order card.'}
                  </p>
                  <p className="text-[11px] text-[#71717A] leading-relaxed">
                    {lang === 'ar'
                      ? 'ملاحظة: في متصفح Chrome على جهاز الكاشير، تشغيله بخيار --kiosk-printing يرسل الفاتورة مباشرة للطابعة الحرارية الافتراضية دون نافذة تأكيد. وإذا منع المتصفح الطباعة التلقائية لعدم وجود تفاعل، سيظهر تنبيه فوري مع زر طباعة داخل تبويب الطلبات.'
                      : 'Note: Launching Chrome on the cashier PC with --kiosk-printing prints silently to the default 80mm thermal printer without a dialog. If a browser blocks background auto-print, an immediate Print Now alert banner appears in the Orders tab.'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={autoPrintEnabled}
                  disabled={autoPrintSaving}
                  onClick={() => void handleToggleAutoPrint()}
                  className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    autoPrintEnabled
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700'
                      : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                  }`}
                >
                  <span
                    className={`w-9 h-5 rounded-full relative transition-colors ${
                      autoPrintEnabled ? 'bg-white/30' : 'bg-[#D4D4D8]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full bg-white shadow-sm absolute top-0.5 transition-all ${
                        autoPrintEnabled ? 'end-0.5' : 'start-0.5'
                      }`}
                    />
                  </span>
                  <span>
                    {autoPrintEnabled
                      ? lang === 'ar'
                        ? 'طباعة تلقائية: مفعّلة'
                        : 'Auto-Print: Enabled'
                      : lang === 'ar'
                      ? 'طباعة تلقائية: متوقفة'
                      : 'Auto-Print: Disabled'}
                  </span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Restore Last Published Version */}
              <div className="bg-white border border-[#E6E6E8] rounded-xl p-6 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#111113]">
                    {t(lang, 'discardDraftTitle')}
                  </h3>
                  <p className="text-sm text-[#5C5C62] mt-1.5 leading-relaxed">
                    {t(lang, 'discardDraftDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDialog({
                      title: t(lang, 'discardDraftTitle'),
                      message: t(lang, 'discardDraftDesc'),
                      onConfirm: async () => {
                        await restoreDraftFromPublished(user.uid);
                        showNotice(
                          'success',
                          lang === 'ar'
                            ? 'تمت استعادة آخر نسخة منشورة.'
                            : 'Draft restored from last published version.'
                        );
                      },
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-[#F3F3F5] text-[#111113] border border-[#D4D4D8] text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t(lang, 'discardDraftBtn')}</span>
                </button>
              </div>

              {/* Restore Official Default Catalog */}
              <div className="bg-white border border-[#E6E6E8] rounded-xl p-6 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-[#111113]">
                    {t(lang, 'factoryResetTitle')}
                  </h3>
                  <p className="text-sm text-[#5C5C62] mt-1.5 leading-relaxed">
                    {t(lang, 'factoryResetDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDialog({
                      title: t(lang, 'factoryResetTitle'),
                      message: t(lang, 'factoryResetDesc'),
                      onConfirm: async () => {
                        await restoreFactoryDefaults(settings, user.uid);
                        showNotice(
                          'success',
                          lang === 'ar'
                            ? 'تمت استعادة بيانات المنيو الأساسية.'
                            : 'Official default catalog restored.'
                        );
                      },
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t(lang, 'factoryResetBtn')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* PRODUCT ADD / EDIT MODAL */}
      {/* =================================================================== */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setProductModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E6E6E8] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6E6E8] flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#111113]">
                {editingProduct ? t(lang, 'editProduct') : t(lang, 'addProduct')}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 space-y-5">
              {/* Image Upload & Live Preview */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-5 rounded-xl overflow-hidden border border-[#E6E6E8]">
                  <ProductImage
                    src={productForm.imageUrl}
                    alt={productForm.nameAr || 'Preview'}
                    isPlaceholder={productForm.isPlaceholderImage || !productForm.imageUrl}
                    lang={lang}
                    compact
                    className="aspect-[4/3] w-full"
                  />
                </div>
                <div className="sm:col-span-7 space-y-2.5">
                  <label className="block text-xs font-semibold text-[#5C5C62]">
                    {t(lang, 'fieldImage')}
                  </label>
                  <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-xs font-semibold rounded-lg cursor-pointer transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>
                      {busyAction === 'upload-product-img' ? '...' : t(lang, 'uploadImage')}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleProductImageUpload}
                      className="hidden"
                    />
                  </label>
                  {productForm.imageUrl && !productForm.isPlaceholderImage && (
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setProductForm((prev) => ({
                            ...prev,
                            imageUrl: '',
                            isPlaceholderImage: true,
                          }))
                        }
                        className="text-xs text-[#5C5C62] hover:text-[#111113] underline cursor-pointer"
                      >
                        {t(lang, 'removeImage')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldNameAr')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.PRODUCT_NAME_MAX}
                    value={productForm.nameAr}
                    onChange={(e) => setProductForm({ ...productForm, nameAr: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg focus:outline-none focus:border-[#111113]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldNameEn')} *
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    maxLength={SCHEMA_LIMITS.PRODUCT_NAME_MAX}
                    value={productForm.nameEn}
                    onChange={(e) => setProductForm({ ...productForm, nameEn: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg focus:outline-none focus:border-[#111113]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldCategory')}
                  </label>
                  <select
                    value={productForm.categoryId}
                    onChange={(e) =>
                      setProductForm({ ...productForm, categoryId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E6E6E8] rounded-lg bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'ar' ? c.nameAr : c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldVolume')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={productForm.volumeMl}
                    onChange={(e) => setProductForm({ ...productForm, volumeMl: e.target.value })}
                    placeholder="500"
                    className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar' ? 'السعر (أو سعر الصغير SAR)' : 'Price (or Small Price SAR)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    placeholder="—"
                    className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {lang === 'ar'
                      ? 'سعر الحجم الكبير SAR (اختياري)'
                      : 'Large Size Price SAR (Optional)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={productForm.largePrice}
                    onChange={(e) =>
                      setProductForm({ ...productForm, largePrice: e.target.value })
                    }
                    placeholder="—"
                    className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldDescAr')}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={SCHEMA_LIMITS.PRODUCT_DESC_MAX}
                    value={productForm.descriptionAr}
                    onChange={(e) =>
                      setProductForm({ ...productForm, descriptionAr: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldDescEn')}
                  </label>
                  <textarea
                    rows={2}
                    dir="ltr"
                    maxLength={SCHEMA_LIMITS.PRODUCT_DESC_MAX}
                    value={productForm.descriptionEn}
                    onChange={(e) =>
                      setProductForm({ ...productForm, descriptionEn: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              {/* Checkboxes */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-[#F0F0F2] text-xs">
                {[
                  { key: 'available', label: t(lang, 'fieldAvailable') },
                  { key: 'visible', label: t(lang, 'fieldVisible') },
                  { key: 'isApproved', label: t(lang, 'fieldApproved') },
                  { key: 'supportsModifiers', label: t(lang, 'fieldSupportsModifiers') },
                  { key: 'volumeApprox', label: t(lang, 'fieldVolumeApprox') },
                  { key: 'needsNameReview', label: t(lang, 'fieldNeedsNameReview') },
                ].map((opt) => (
                  <label key={opt.key} className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(productForm[opt.key as keyof typeof productForm])}
                      onChange={(e) =>
                        setProductForm({
                          ...productForm,
                          [opt.key]: e.target.checked,
                        })
                      }
                      className="rounded border-[#D4D4D8] accent-[#111113]"
                    />
                    <span className="text-[#111113]">{opt.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E6E6E8]">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-[#5C5C62] hover:text-[#111113] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-product'}
                  className="px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {busyAction === 'save-product' ? t(lang, 'saving') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CATEGORY ADD / EDIT MODAL */}
      {/* =================================================================== */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setCategoryModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E6E6E8] rounded-2xl max-w-lg w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6E6E8] flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#111113]">
                {editingCategory ? t(lang, 'editCategory') : t(lang, 'addCategory')}
              </h3>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                  {t(lang, 'fieldNameAr')} *
                </label>
                <input
                  type="text"
                  required
                  maxLength={SCHEMA_LIMITS.CATEGORY_NAME_MAX}
                  value={categoryForm.nameAr}
                  onChange={(e) => setCategoryForm({ ...categoryForm, nameAr: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                  {t(lang, 'fieldNameEn')} *
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  maxLength={SCHEMA_LIMITS.CATEGORY_NAME_MAX}
                  value={categoryForm.nameEn}
                  onChange={(e) => setCategoryForm({ ...categoryForm, nameEn: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldSubtitleAr')}
                  </label>
                  <input
                    type="text"
                    maxLength={SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX}
                    value={categoryForm.subtitleAr}
                    onChange={(e) =>
                      setCategoryForm({ ...categoryForm, subtitleAr: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldSubtitleEn')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={SCHEMA_LIMITS.CATEGORY_SUBTITLE_MAX}
                    value={categoryForm.subtitleEn}
                    onChange={(e) =>
                      setCategoryForm({ ...categoryForm, subtitleEn: e.target.value })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={categoryForm.visible}
                    onChange={(e) =>
                      setCategoryForm({ ...categoryForm, visible: e.target.checked })
                    }
                    className="accent-[#111113]"
                  />
                  <span>{t(lang, 'fieldVisible')}</span>
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111113] hover:text-[#5C5C62] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t(lang, 'uploadImage')}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleCategoryImageUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E6E6E8]">
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="px-4 py-2 text-sm text-[#5C5C62] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-category'}
                  className="px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {busyAction === 'save-category' ? t(lang, 'saving') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODIFIER ADD / EDIT MODAL */}
      {/* =================================================================== */}
      {modifierModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setModifierModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E6E6E8] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E6E6E8] flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#111113]">
                {editingModifier ? t(lang, 'editModifier') : t(lang, 'addModifier')}
              </h3>
              <button
                type="button"
                onClick={() => setModifierModalOpen(false)}
                className="p-1.5 text-[#5C5C62] hover:text-[#111113] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModifier} className="p-6 space-y-4">
              <div className="grid grid-cols-3 gap-2">
                {(['flavor', 'topping', 'option'] as const).map((typeVal) => (
                  <button
                    key={typeVal}
                    type="button"
                    onClick={() =>
                      setModifierForm((prev) => ({
                        ...prev,
                        type: typeVal,
                        price:
                          typeVal === 'topping' && prev.price === ''
                            ? String(defaultToppingPrice)
                            : prev.price,
                      }))
                    }
                    className={`py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                      modifierForm.type === typeVal
                        ? 'bg-[#111113] text-white border-[#111113]'
                        : 'bg-white text-[#5C5C62] border-[#E6E6E8]'
                    }`}
                  >
                    {typeVal === 'flavor'
                      ? t(lang, 'modifierTypeFlavor')
                      : typeVal === 'topping'
                      ? t(lang, 'modifierTypeTopping')
                      : t(lang, 'modifierTypeOption')}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldNameAr')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.MODIFIER_NAME_MAX}
                    value={modifierForm.nameAr}
                    onChange={(e) => setModifierForm({ ...modifierForm, nameAr: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                    {t(lang, 'fieldNameEn')} *
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    maxLength={SCHEMA_LIMITS.MODIFIER_NAME_MAX}
                    value={modifierForm.nameEn}
                    onChange={(e) => setModifierForm({ ...modifierForm, nameEn: e.target.value })}
                    className="w-full px-3.5 py-2 text-sm border border-[#E6E6E8] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5C5C62] mb-1">
                  {t(lang, 'fieldPrice')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={modifierForm.price}
                  onChange={(e) => setModifierForm({ ...modifierForm, price: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm font-mono-num border border-[#E6E6E8] rounded-lg"
                />
              </div>

              {/* Optional Custom Preview Image for Choice / Flavor */}
              <div className="space-y-2 rounded-xl border border-[#E6E6E8] bg-[#FAFAFA] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#111113]">
                      {lang === 'ar' ? 'صورة هذا الخيار / النكهة (اختياري)' : 'Choice / Flavor Preview Photo (Optional)'}
                    </label>
                    <p className="text-[11px] text-[#5C5C62] mt-0.5">
                      {lang === 'ar'
                        ? 'عند اختيار العميل لهذا الخيار تتغير صورة المنتج تلقائياً لهذه الصورة.'
                        : 'When a customer picks this option, the preview photo switches to this image.'}
                    </p>
                  </div>
                  {modifierForm.imageUrl && (
                    <button
                      type="button"
                      onClick={() => setModifierForm((prev) => ({ ...prev, imageUrl: '' }))}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer shrink-0"
                    >
                      {lang === 'ar' ? 'إزالة' : 'Remove'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {modifierForm.imageUrl && (
                    <img
                      src={modifierForm.imageUrl}
                      alt={modifierForm.nameAr || modifierForm.nameEn || 'Preview'}
                      className="w-14 h-14 rounded-lg object-cover border border-[#E6E6E8] shrink-0 bg-white"
                    />
                  )}
                  <div className="flex-1 space-y-2 min-w-0">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4D4D8] bg-white text-xs font-semibold text-[#111113] hover:bg-[#F4F4F6] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'upload-mod-img'
                          ? lang === 'ar'
                            ? 'جاري الرفع...'
                            : 'Uploading...'
                          : lang === 'ar'
                          ? 'رفع صورة من الجهاز'
                          : 'Upload Image'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleModifierImageUpload}
                        className="hidden"
                        disabled={busyAction === 'upload-mod-img'}
                      />
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="/images/products/..."
                      value={modifierForm.imageUrl}
                      onChange={(e) =>
                        setModifierForm((prev) => ({ ...prev, imageUrl: e.target.value }))
                      }
                      className="w-full px-3 py-1.5 text-xs border border-[#E6E6E8] rounded-lg bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Linked Products Picker */}
              <div>
                <label className="block text-xs font-semibold text-[#5C5C62] mb-2">
                  {t(lang, 'linkedProducts')}
                </label>
                <div className="max-h-40 overflow-y-auto border border-[#E6E6E8] rounded-lg divide-y divide-[#F4F4F6]">
                  {products.map((p) => {
                    const checked = modifierForm.productIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setModifierForm((prev) => ({
                            ...prev,
                            productIds: checked
                              ? prev.productIds.filter((id) => id !== p.id)
                              : [...prev.productIds, p.id],
                          }))
                        }
                        className="w-full px-3 py-2 flex items-center justify-between text-xs hover:bg-[#FAFAFA] cursor-pointer"
                      >
                        <span className="font-medium text-[#111113]">
                          {lang === 'ar' ? p.nameAr : p.nameEn}
                        </span>
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            checked
                              ? 'bg-[#111113] border-[#111113] text-white'
                              : 'border-[#D4D4D8]'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-5 pt-2 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={modifierForm.active}
                    onChange={(e) =>
                      setModifierForm({ ...modifierForm, active: e.target.checked })
                    }
                    className="accent-[#111113]"
                  />
                  <span>{t(lang, 'active')}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={modifierForm.isApproved}
                    onChange={(e) =>
                      setModifierForm({ ...modifierForm, isApproved: e.target.checked })
                    }
                    className="accent-[#111113]"
                  />
                  <span>{t(lang, 'fieldApproved')}</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E6E6E8]">
                <button
                  type="button"
                  onClick={() => setModifierModalOpen(false)}
                  className="px-4 py-2 text-sm text-[#5C5C62] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-modifier'}
                  className="px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {busyAction === 'save-modifier' ? t(lang, 'saving') : t(lang, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* CONFIRMATION DIALOG */}
      {/* =================================================================== */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            className="bg-white border border-[#E6E6E8] rounded-xl max-w-sm w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-[#111113]">{confirmDialog.title}</h3>
            <p className="text-sm text-[#5C5C62] leading-relaxed">{confirmDialog.message}</p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-sm text-[#5C5C62] cursor-pointer"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  try {
                    await fn();
                  } catch (err) {
                    showNotice('error', err instanceof Error ? err.message : 'Action failed');
                  }
                }}
                className="px-4 py-2 bg-[#111113] hover:bg-[#27272A] text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {t(lang, 'confirmAction')}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* =================================================================== */}
      {/* CHANGE PASSWORD MODAL */}
      {/* =================================================================== */}
      {passwordModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPasswordModalOpen(false)}
        >
          <div
            className="bg-white border border-[#E6E6E8] rounded-2xl max-w-md w-full p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0F0F2]">
              <h3 className="text-base font-bold text-[#111113]">
                {lang === 'ar' ? 'تغيير كلمة مرور الإدارة' : 'Change Admin Password'}
              </h3>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="p-1 text-[#71717A] hover:text-[#111113] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              className="space-y-3.5"
              onSubmit={async (e) => {
                e.preventDefault();
                setPwdModalError(null);
                const cleanCurrent = normalizeDigitsInput(currentPwdInput).trim();
                const cleanNew = normalizeDigitsInput(newPwdInput).trim();
                const cleanConfirm = normalizeDigitsInput(confirmNewPwdInput).trim();

                if (!cleanCurrent) {
                  setPwdModalError(
                    lang === 'ar' ? 'أدخل كلمة المرور الحالية.' : 'Enter your current password.'
                  );
                  return;
                }
                if (cleanNew.length < 8) {
                  setPwdModalError(
                    lang === 'ar'
                      ? 'كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.'
                      : 'New password must be at least 8 characters.'
                  );
                  return;
                }
                if (cleanNew !== cleanConfirm) {
                  setPwdModalError(
                    lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'New passwords do not match.'
                  );
                  return;
                }

                setPwdSaving(true);
                try {
                  const res = await changeAdminPassword(cleanCurrent, cleanNew);
                  if (res.recoveryCode) {
                    setFreshRecoveryCode(res.recoveryCode);
                    setRecoveryCopied(false);
                  }
                  setPasswordModalOpen(false);
                  showNotice(
                    'success',
                    lang === 'ar'
                      ? 'تم تحديث كلمة المرور وإنشاء رمز استرداد جديد.'
                      : 'Password updated and a fresh recovery code was generated.'
                  );
                } catch (err) {
                  setPwdModalError(formatAuthError(err));
                } finally {
                  setPwdSaving(false);
                }
              }}
            >
              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1">
                  {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
                </label>
                <div className="relative">
                  <input
                    type={showModalPwd ? 'text' : 'password'}
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={currentPwdInput}
                    onChange={(e) => setCurrentPwdInput(normalizeDigitsInput(e.target.value))}
                    className="w-full px-3.5 pe-10 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPwd((prev) => !prev)}
                    className="absolute top-1/2 -translate-y-1/2 end-3 text-[#71717A] hover:text-[#111113] cursor-pointer"
                  >
                    {showModalPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1">
                  {lang === 'ar' ? 'كلمة المرور الجديدة (8 أحرف على الأقل)' : 'New Password (min 8 chars)'}
                </label>
                <input
                  type={showModalPwd ? 'text' : 'password'}
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={newPwdInput}
                  onChange={(e) => setNewPwdInput(normalizeDigitsInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111113] mb-1">
                  {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                </label>
                <input
                  type={showModalPwd ? 'text' : 'password'}
                  dir="ltr"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  value={confirmNewPwdInput}
                  onChange={(e) => setConfirmNewPwdInput(normalizeDigitsInput(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-lg focus:outline-none"
                />
              </div>

              {pwdModalError && (
                <div className="p-3 rounded-lg bg-[#111113] text-white text-xs leading-relaxed">
                  {pwdModalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5C5C62] cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="px-5 py-2.5 bg-[#111113] hover:bg-[#27272A] disabled:opacity-60 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {pwdSaving
                    ? lang === 'ar'
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : lang === 'ar'
                    ? 'حفظ كلمة المرور'
                    : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* NEAT A4 PRINTABLE MENU MODAL (Admin Only) */}
      {/* =================================================================== */}
      <PrintableMenuModal
        open={printMenuOpen}
        lang={lang}
        categories={categories}
        products={products}
        modifiers={modifiers}
        defaultToppingPrice={defaultToppingPrice}
        onClose={() => setPrintMenuOpen(false)}
      />
    </div>
  );
}

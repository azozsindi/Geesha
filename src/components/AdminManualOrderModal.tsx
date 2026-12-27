import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Gift,
  Loader2,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CreateOrderItemInput,
  CustomerOrder,
  Language,
  LoyaltyMemberProfile,
  MenuCategory,
  MenuModifier,
  MenuProduct,
  OrderPaymentMethod,
  OrderPaymentStatus,
  PromoBoardConfig,
} from '../types/menu';
import { DEFAULT_PRODUCT_IMAGES } from '../catalog/defaultMenu';
import { ProductImage } from './ProductImage';
import { ProductDetailModal } from './ProductDetailModal';
import { SaudiRiyalSymbol } from './SaudiRiyalSymbol';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import { useEscapeKey } from '../lib/useEscapeKey';
import {
  formatCategoryName,
  formatDisplayName,
  formatFoodSizeLabel,
  formatProductPortion,
  matchesMenuSearch,
  toWesternDigits,
} from '../lib/formatters';
import {
  LAUNCH_CAMPAIGN_LABEL,
  SIGNATURE_BILINGUAL_TITLE,
  SIGNATURE_PRODUCT_ID,
  formatSar,
  getActiveLaunchDiscountPercent,
  isKeptPriceModeActive,
  resolveItemPricing,
  roundSar,
} from '../lib/pricing';
import { createAdminManualOrder } from '../lib/orderService';
import {
  lookupAdminLoyaltyMember,
  type AdminLoyaltyLookupResult,
} from '../lib/loyaltyClient';

interface AdminManualOrderModalProps {
  open: boolean;
  lang: Language;
  categories: MenuCategory[];
  products: MenuProduct[];
  modifiers: MenuModifier[];
  defaultToppingPrice: number;
  promoBoard?: PromoBoardConfig | null;
  onClose: () => void;
  onOrderCreated: (result: {
    order: CustomerOrder;
    loyaltyMember: LoyaltyMemberProfile | null;
    loyaltyMemberCreated: boolean;
  }) => void;
}

function normalizeCashierSaudiPhone(raw: string): string | null {
  const digits = toWesternDigits(raw).replace(/[\s\-().+]/g, '');
  if (!digits) return null;
  let local = digits;
  if (local.startsWith('00966') && local.length === 14) {
    local = `0${local.slice(5)}`;
  } else if (local.startsWith('966') && local.length === 12) {
    local = `0${local.slice(3)}`;
  } else if (local.length === 9 && local.startsWith('5')) {
    local = `0${local}`;
  }
  return /^05\d{8}$/.test(local) ? local : null;
}

export function AdminManualOrderModal({
  open,
  lang,
  categories,
  products,
  modifiers,
  defaultToppingPrice,
  promoBoard = null,
  onClose,
  onOrderCreated,
}: AdminManualOrderModalProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobilePane, setMobilePane] = useState<'catalog' | 'cart'>('catalog');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customizingProduct, setCustomizingProduct] = useState<MenuProduct | null>(null);

  // Order details & cashier checkout fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>('card');
  const [paymentStatus, setPaymentStatus] = useState<OrderPaymentStatus>('paid');
  const [redeemFreeCup, setRedeemFreeCup] = useState(false);

  // Loyalty lookup state
  const [loyaltyLookup, setLoyaltyLookup] = useState<AdminLoyaltyLookupResult | null>(null);
  const [loyaltyLookupLoading, setLoyaltyLookupLoading] = useState(false);
  const [loyaltyLookupError, setLoyaltyLookupError] = useState<string | null>(null);
  const lookupSeqRef = useRef(0);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useBodyScrollLock(open);
  useEscapeKey(open && !customizingProduct, onClose);

  // Reset modal state whenever opened cleanly
  useEffect(() => {
    if (!open) return;
    setSelectedCategoryId('all');
    setSearchQuery('');
    setMobilePane('catalog');
    setCart([]);
    setCustomizingProduct(null);
    setCustomerName('');
    setCustomerPhone('');
    setNotes('');
    setPaymentMethod('card');
    setPaymentStatus('paid');
    setRedeemFreeCup(false);
    setLoyaltyLookup(null);
    setLoyaltyLookupLoading(false);
    setLoyaltyLookupError(null);
    setSubmitError(null);
  }, [open]);

  // Published available catalog items
  const availableProducts = useMemo(
    () =>
      products
        .filter((p) => p.visible && p.isApproved && p.available && p.price !== null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [products]
  );

  const activeModifiers = useMemo(
    () =>
      modifiers
        .filter((m) => m.active && m.isApproved)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [modifiers]
  );

  const standaloneSauces = useMemo(
    () => activeModifiers.filter((m) => m.type === 'topping'),
    [activeModifiers]
  );

  const visibleCategories = useMemo(() => {
    const productCatIds = new Set(availableProducts.map((p) => p.categoryId));
    return categories
      .filter((c) => {
        if (!c.visible) return false;
        if (c.id === 'cat_extras') return standaloneSauces.length > 0;
        return productCatIds.has(c.id);
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [categories, availableProducts, standaloneSauces.length]);

  const modifiersByProduct = useMemo(() => {
    const map = new Map<string, { flavors: MenuModifier[]; options: MenuModifier[]; toppings: MenuModifier[] }>();
    for (const mod of activeModifiers) {
      for (const pid of mod.productIds) {
        let entry = map.get(pid);
        if (!entry) {
          entry = { flavors: [], options: [], toppings: [] };
          map.set(pid, entry);
        }
        if (mod.type === 'flavor') entry.flavors.push(mod);
        else if (mod.type === 'option') entry.options.push(mod);
        else if (mod.type === 'topping') entry.toppings.push(mod);
      }
    }
    return map;
  }, [activeModifiers]);

  const filteredProducts = useMemo(() => {
    return availableProducts.filter((p) => {
      if (selectedCategoryId === 'cat_extras') return false;
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!searchQuery.trim()) return true;
      const linked = modifiersByProduct.get(p.id);
      const modText = linked
        ? [...linked.flavors, ...linked.options].map((m) => `${m.nameAr} ${m.nameEn}`)
        : [];
      return matchesMenuSearch(searchQuery, [
        p.nameAr,
        p.nameEn,
        formatDisplayName(p.nameAr),
        formatDisplayName(p.nameEn),
        p.descriptionAr,
        p.descriptionEn,
        ...modText,
      ]);
    });
  }, [availableProducts, selectedCategoryId, searchQuery, modifiersByProduct]);

  const filteredSauces = useMemo(() => {
    if (selectedCategoryId !== 'all' && selectedCategoryId !== 'cat_extras') return [];
    return standaloneSauces.filter((s) => {
      if (!searchQuery.trim()) return true;
      return matchesMenuSearch(searchQuery, [
        s.nameAr,
        s.nameEn,
        formatDisplayName(s.nameAr),
        formatDisplayName(s.nameEn),
        'صلصة صوص إضافات sauce topping',
      ]);
    });
  }, [standaloneSauces, selectedCategoryId, searchQuery]);

  // Live Saudi mobile validation + loyalty lookup
  const normalizedPhone = useMemo(
    () => normalizeCashierSaudiPhone(customerPhone),
    [customerPhone]
  );

  useEffect(() => {
    if (!open) return;
    const rawTrimmed = customerPhone.trim();
    if (!rawTrimmed || !normalizedPhone) {
      setLoyaltyLookup(null);
      setLoyaltyLookupLoading(false);
      setLoyaltyLookupError(null);
      setRedeemFreeCup(false);
      return;
    }

    const seq = ++lookupSeqRef.current;
    setLoyaltyLookupLoading(true);
    setLoyaltyLookupError(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await lookupAdminLoyaltyMember(normalizedPhone);
        if (lookupSeqRef.current !== seq) return;
        setLoyaltyLookup(res);
        if (!res.member || res.member.freeCupsAvailable < 1) {
          setRedeemFreeCup(false);
        }
      } catch (err) {
        if (lookupSeqRef.current !== seq) return;
        setLoyaltyLookup(null);
        setRedeemFreeCup(false);
        setLoyaltyLookupError(
          err instanceof Error && err.message === 'INVALID_SAUDI_PHONE'
            ? lang === 'ar'
              ? 'صيغة رقم الجوال السعودي غير صحيحة.'
              : 'Invalid Saudi mobile number.'
            : lang === 'ar'
            ? 'تعذّر التحقق من سجل الولاء حالياً.'
            : 'Could not look up loyalty profile right now.'
        );
      } finally {
        if (lookupSeqRef.current === seq) {
          setLoyaltyLookupLoading(false);
        }
      }
    }, 220);

    return () => window.clearTimeout(timer);
  }, [open, customerPhone, normalizedPhone, lang]);

  // Cart manipulation helpers
  const addItemToCart = (incoming: CartItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.cartKey === incoming.cartKey);
      if (idx === -1) return [...prev, incoming];
      const next = [...prev];
      next[idx] = {
        ...next[idx],
        quantity: Math.min(20, next[idx].quantity + incoming.quantity),
      };
      return next;
    });
    setSubmitError(null);
  };

  const quickAddSimpleProduct = (product: MenuProduct, size: 'standard' | 'small' | 'large') => {
    const isSig = product.id === SIGNATURE_PRODUCT_ID;
    const rawPrice = size === 'large' ? product.largePrice ?? product.price ?? 0 : product.price ?? 0;
    const priced = resolveItemPricing(rawPrice, promoBoard, { isSignatureCup: isSig });
    const sizeLabel =
      size === 'small'
        ? formatFoodSizeLabel(product.id, 'small', product.smallSizeLabel, lang)
        : size === 'large'
        ? formatFoodSizeLabel(product.id, 'large', product.largeSizeLabel, lang)
        : formatProductPortion(product, lang) || undefined;

    addItemToCart({
      cartKey: ['product', product.id, size, '', '', ''].join('|'),
      kind: 'product',
      itemId: product.id,
      nameAr: formatDisplayName(product.nameAr),
      nameEn: formatDisplayName(product.nameEn),
      size,
      sizeLabel,
      cupChoice: null,
      bowlChoice: null,
      unitPrice: priced.finalPrice,
      originalUnitPrice: priced.originalPrice,
      quantity: 1,
    });
  };

  const quickAddSauce = (sauce: MenuModifier) => {
    const priced = resolveItemPricing(sauce.price ?? defaultToppingPrice, promoBoard);
    addItemToCart({
      cartKey: `sauce|${sauce.id}`,
      kind: 'sauce',
      itemId: sauce.id,
      nameAr: formatDisplayName(sauce.nameAr),
      nameEn: formatDisplayName(sauce.nameEn),
      size: 'standard',
      sizeLabel: '60 ml',
      unitPrice: priced.finalPrice,
      originalUnitPrice: priced.originalPrice,
      quantity: 1,
    });
  };

  const updateCartQuantity = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey ? { ...item, quantity: Math.min(20, item.quantity + delta) } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const removeCartItem = (cartKey: string) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey));
  };

  // Cart pricing & loyalty math
  const totalItemsCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const subtotalBeforeDiscount = useMemo(
    () =>
      roundSar(
        cart.reduce(
          (sum, item) => sum + (item.originalUnitPrice ?? item.unitPrice) * item.quantity,
          0
        )
      ),
    [cart]
  );

  const subtotalAfterLaunch = useMemo(
    () => roundSar(cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)),
    [cart]
  );

  const launchSavings = useMemo(
    () => roundSar(Math.max(0, subtotalBeforeDiscount - subtotalAfterLaunch)),
    [subtotalBeforeDiscount, subtotalAfterLaunch]
  );

  const activeLaunchPct = getActiveLaunchDiscountPercent(promoBoard);
  const keptModeActive = isKeptPriceModeActive(promoBoard);

  const signatureLines = useMemo(
    () => cart.filter((item) => item.kind === 'product' && item.itemId === SIGNATURE_PRODUCT_ID),
    [cart]
  );
  const totalSignatureCups = useMemo(
    () => signatureLines.reduce((sum, item) => sum + item.quantity, 0),
    [signatureLines]
  );

  const sigProduct = useMemo(
    () => availableProducts.find((p) => p.id === SIGNATURE_PRODUCT_ID),
    [availableProducts]
  );
  const effectiveSigCupPrice = useMemo(
    () =>
      resolveItemPricing(sigProduct?.price ?? 30, promoBoard, {
        isSignatureCup: true,
      }).finalPrice,
    [sigProduct, promoBoard]
  );

  const canRedeemFreeCup = Boolean(
    normalizedPhone &&
      loyaltyLookup?.member &&
      loyaltyLookup.member.freeCupsAvailable > 0 &&
      totalSignatureCups > 0
  );

  useEffect(() => {
    if (!canRedeemFreeCup && redeemFreeCup) {
      setRedeemFreeCup(false);
    }
  }, [canRedeemFreeCup, redeemFreeCup]);

  const loyaltyDiscountAmount = useMemo(() => {
    if (!redeemFreeCup || !canRedeemFreeCup || signatureLines.length === 0) return 0;
    return roundSar(
      Math.min(effectiveSigCupPrice, signatureLines[0].unitPrice, subtotalAfterLaunch)
    );
  }, [redeemFreeCup, canRedeemFreeCup, signatureLines, effectiveSigCupPrice, subtotalAfterLaunch]);

  const finalPayableTotal = useMemo(
    () => roundSar(Math.max(0, subtotalAfterLaunch - loyaltyDiscountAmount)),
    [subtotalAfterLaunch, loyaltyDiscountAmount]
  );

  const pendingStampsForOrder = useMemo(() => {
    if (!normalizedPhone) return 0;
    return Math.max(0, totalSignatureCups - (redeemFreeCup && canRedeemFreeCup ? 1 : 0));
  }, [normalizedPhone, totalSignatureCups, redeemFreeCup, canRedeemFreeCup]);

  // Submit Manual Order
  const handleSubmit = async () => {
    setSubmitError(null);
    if (cart.length === 0) {
      setSubmitError(
        lang === 'ar' ? 'أضف صنفاً واحداً على الأقل قبل إرسال الطلب.' : 'Add at least one item first.'
      );
      return;
    }

    const rawPhone = customerPhone.trim();
    if (rawPhone && !normalizedPhone) {
      setSubmitError(
        lang === 'ar'
          ? 'صيغة رقم الجوال السعودي غير صحيحة (مثال: 05XXXXXXXX).'
          : 'Invalid Saudi mobile number format (e.g. 05XXXXXXXX).'
      );
      return;
    }

    const payloadItems: CreateOrderItemInput[] = cart.map((item) => ({
      kind: item.kind,
      itemId: item.itemId,
      size: item.size,
      cupModifierId: item.cupChoice?.id,
      bowlModifierId: item.bowlChoice?.id,
      sauceIds: item.extraSauces?.map((s) => s.id),
      quantity: item.quantity,
    }));

    setSubmitting(true);
    try {
      const result = await createAdminManualOrder({
        customerName: customerName.trim() || undefined,
        customerPhone: normalizedPhone || undefined,
        notes: notes.trim() || undefined,
        paymentMethod,
        paymentStatus,
        items: payloadItems,
        redeemFreeSignatureCup: redeemFreeCup && canRedeemFreeCup,
      });
      onOrderCreated(result);
      onClose();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_SAUDI_PHONE') {
        setSubmitError(
          lang === 'ar'
            ? 'رقم الجوال السعودي غير صحيح (يجب أن يبدأ بـ 05 ويتكون من 10 أرقام).'
            : 'Invalid Saudi mobile number (must start with 05 and be 10 digits).'
        );
      } else if (code === 'NO_FREE_CUP_AVAILABLE') {
        setSubmitError(
          lang === 'ar'
            ? 'لا تتوفر مكافأة قيشا سيجنتشر مجانية في رصيد هذا العميل.'
            : "This customer does not have an available free GEESHA'S SIGNATURE reward."
        );
      } else if (code === 'LOYALTY_SIGNATURE_CUP_REQUIRED') {
        setSubmitError(
          lang === 'ar'
            ? 'يجب إضافة قيشا سيجنتشر للطلب لتفعيل المكافأة المجانية.'
            : "Add GEESHA'S SIGNATURE to redeem the free reward."
        );
      } else if (code === 'ITEM_UNAVAILABLE') {
        setSubmitError(
          lang === 'ar'
            ? 'أحد الأصناف المختارة غير متاح حالياً في المنيو المنشور.'
            : 'One of the selected items is currently unavailable on the published menu.'
        );
      } else {
        setSubmitError(
          lang === 'ar'
            ? 'تعذّر إنشاء الطلب اليدوي، حاول مرة أخرى.'
            : 'Could not submit the manual order. Please try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const isPhoneInvalidPartial = Boolean(customerPhone.trim() && !normalizedPhone);

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-0 sm:p-3 lg:p-5 overscroll-none"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={lang === 'ar' ? 'طلب يدوي جديد للكاشير' : 'New Cashier Manual Order'}
      >
        <div
          className="w-full h-full sm:max-w-7xl sm:h-[92dvh] bg-[#FAFAFA] sm:rounded-2xl border border-[#E6E6E8] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Workspace Header */}
          <div className="bg-white border-b border-[#E6E6E8] px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0 flex items-center gap-3 flex-wrap">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-[#111113] leading-tight">
                  {lang === 'ar' ? 'طلب يدوي جديد للكاشير' : 'New Cashier Manual Order'}
                </h2>
                <p className="text-[11px] sm:text-xs text-[#5C5C62] mt-0.5">
                  {lang === 'ar'
                    ? 'المنيو المنشور بأسعاره الحالية · لا يرتبط بحساب ولاء جهاز الكاشير'
                    : 'Live published menu prices · Isolated from cashier device loyalty'}
                </p>
              </div>
              {activeLaunchPct > 0 && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                  {lang === 'ar'
                    ? `${LAUNCH_CAMPAIGN_LABEL.ar} (-${activeLaunchPct}%)`
                    : `${LAUNCH_CAMPAIGN_LABEL.en} (-${activeLaunchPct}%)`}
                </span>
              )}
              {keptModeActive && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-[#111113] text-white whitespace-nowrap">
                  {lang === 'ar' ? 'وضع ثبّتناه (24 ر.س)' : 'Kept Price Mode (24 SAR)'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              className="w-10 h-10 rounded-xl border border-[#E6E6E8] bg-[#FAFAFA] hover:bg-[#111113] hover:text-white text-[#111113] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile Pane Switcher */}
          <div className="lg:hidden bg-white border-b border-[#E6E6E8] px-3 py-2 grid grid-cols-2 gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobilePane('catalog')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                mobilePane === 'catalog'
                  ? 'bg-[#111113] text-white'
                  : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8]'
              }`}
            >
              {lang === 'ar' ? 'أصناف المنيو' : 'Menu Items'}
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('cart')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                mobilePane === 'cart'
                  ? 'bg-[#111113] text-white'
                  : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8]'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>
                {lang === 'ar' ? `السلة والإرسال (${totalItemsCount})` : `Order (${totalItemsCount})`}
              </span>
            </button>
          </div>

          {/* Main Split Workspace */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* LEFT/MAIN PANE: Published Menu Grid */}
            <div
              className={`flex-1 min-w-0 flex flex-col overflow-hidden ${
                mobilePane === 'cart' ? 'hidden lg:flex' : 'flex'
              }`}
            >
              {/* Search & Category Strip */}
              <div className="bg-white border-b border-[#E6E6E8] p-3 sm:p-4 space-y-3 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'ابحث عن صنف أو صلصة (قيشا سيجنتشر، كركدية، بطاطس، ثومية...)'
                        : 'Search items or sauces...'
                    }
                    className="w-full ps-10 pe-9 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={lang === 'ar' ? 'مسح البحث' : 'Clear search'}
                      className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 text-[#71717A] hover:text-[#111113] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('all')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selectedCategoryId === 'all'
                        ? 'bg-[#111113] text-white'
                        : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                    }`}
                  >
                    {lang === 'ar' ? 'الكل' : 'All'}
                  </button>
                  {visibleCategories.map((cat) => {
                    const active = selectedCategoryId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategoryId(cat.id)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#111113] text-white'
                            : 'bg-[#FAFAFA] text-[#5C5C62] border border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                        }`}
                      >
                        {cat.id === 'cat_signature'
                          ? SIGNATURE_BILINGUAL_TITLE
                          : formatCategoryName(lang === 'ar' ? cat.nameAr : cat.nameEn, lang)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Product & Sauce Cards */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-5">
                {filteredProducts.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {filteredProducts.map((product) => {
                      const linked = modifiersByProduct.get(product.id);
                      const hasRequiredChoices = Boolean(
                        linked && (linked.flavors.length > 0 || linked.options.length > 0)
                      );
                      const hasExtraSauces = Boolean(linked && linked.toppings.length > 0);
                      const hasDualSize =
                        product.price !== null &&
                        product.largePrice !== null &&
                        product.largePrice !== undefined;
                      const isSig = product.id === SIGNATURE_PRODUCT_ID;
                      const smallPrice = resolveItemPricing(product.price ?? 0, promoBoard, {
                        isSignatureCup: isSig,
                      });
                      const largePrice = hasDualSize
                        ? resolveItemPricing(product.largePrice ?? 0, promoBoard, {
                            isSignatureCup: isSig,
                          })
                        : null;
                      const photoSrc =
                        product.imageUrl && !product.isPlaceholderImage
                          ? product.imageUrl
                          : DEFAULT_PRODUCT_IMAGES[product.id] || product.imageUrl;
                      const displayName = isSig
                        ? SIGNATURE_BILINGUAL_TITLE
                        : formatDisplayName(lang === 'ar' ? product.nameAr : product.nameEn);
                      const inCartQty = cart
                        .filter((c) => c.kind === 'product' && c.itemId === product.id)
                        .reduce((s, c) => s + c.quantity, 0);

                      return (
                        <div
                          key={product.id}
                          className={`bg-white rounded-2xl border p-3 flex flex-col justify-between gap-3 transition-colors ${
                            inCartQty > 0 ? 'border-[#111113] ring-1 ring-[#111113]/15' : 'border-[#E6E6E8]'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => setCustomizingProduct(product)}
                              className="w-16 h-20 rounded-xl overflow-hidden bg-[#EAE4DA] shrink-0 cursor-pointer"
                            >
                              <ProductImage
                                src={photoSrc}
                                alt={displayName}
                                lang={lang}
                                sizesPreset="card"
                                className="w-full h-full"
                              />
                            </button>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setCustomizingProduct(product)}
                                  className="text-start text-sm font-bold text-[#111113] leading-snug hover:underline cursor-pointer"
                                >
                                  {displayName}
                                </button>
                                {inCartQty > 0 && (
                                  <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#111113] text-white shrink-0">
                                    {inCartQty}×
                                  </span>
                                )}
                              </div>

                              <div className="text-[11px] text-[#71717A] mt-0.5">
                                {formatProductPortion(product, lang)}
                              </div>

                              {!hasDualSize && (
                                <div className="mt-1.5 font-mono-num text-base font-bold text-[#111113] inline-flex items-baseline gap-2 flex-wrap">
                                  {smallPrice.isDiscounted && (
                                    <bdi
                                      dir="ltr"
                                      className="text-sm font-bold text-red-600 line-through decoration-red-600 decoration-2"
                                    >
                                      {formatSar(smallPrice.originalPrice)}
                                    </bdi>
                                  )}
                                  <span className="inline-flex items-center gap-1">
                                    <bdi dir="ltr">{formatSar(smallPrice.finalPrice)}</bdi>
                                    <SaudiRiyalSymbol className="h-[0.8em] w-auto text-[#5C5C62]" />
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Fast Cashier Action Buttons */}
                          {hasDualSize && largePrice ? (
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => quickAddSimpleProduct(product, 'small')}
                                  className="py-2.5 px-2.5 rounded-xl bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5"
                                >
                                  <span>{lang === 'ar' ? '+ صغير' : '+ Small'}</span>
                                  <span className="font-mono-num text-xs inline-flex items-baseline gap-1.5">
                                    {smallPrice.isDiscounted && (
                                      <bdi dir="ltr" className="font-bold text-red-400 line-through decoration-red-400 decoration-2">
                                        {formatSar(smallPrice.originalPrice)}
                                      </bdi>
                                    )}
                                    <bdi dir="ltr">{formatSar(smallPrice.finalPrice)}</bdi>
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => quickAddSimpleProduct(product, 'large')}
                                  className="py-2.5 px-2.5 rounded-xl bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold transition-colors cursor-pointer flex flex-col items-center justify-center gap-0.5"
                                >
                                  <span>{lang === 'ar' ? '+ كبير' : '+ Large'}</span>
                                  <span className="font-mono-num text-xs inline-flex items-baseline gap-1.5">
                                    {largePrice.isDiscounted && (
                                      <bdi dir="ltr" className="font-bold text-red-400 line-through decoration-red-400 decoration-2">
                                        {formatSar(largePrice.originalPrice)}
                                      </bdi>
                                    )}
                                    <bdi dir="ltr">{formatSar(largePrice.finalPrice)}</bdi>
                                  </span>
                                </button>
                              </div>
                              {hasExtraSauces && (
                                <button
                                  type="button"
                                  onClick={() => setCustomizingProduct(product)}
                                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#FAFAFA] hover:bg-[#F4F4F5] text-[#5C5C62] hover:text-[#111113] border border-[#E6E6E8] text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                                >
                                  <SlidersHorizontal className="w-3 h-3" />
                                  <span>
                                    {lang === 'ar' ? 'تخصيص مع صلصات إضافية' : 'Customize with sauces'}
                                  </span>
                                </button>
                              )}
                            </div>
                          ) : hasRequiredChoices ? (
                            <button
                              type="button"
                              onClick={() => setCustomizingProduct(product)}
                              className="w-full py-2.5 px-3 rounded-xl bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                              <span>
                                {isSig
                                  ? lang === 'ar'
                                    ? 'اختر المشروب والصحن'
                                    : 'Choose Drink & Bowl'
                                  : lang === 'ar'
                                  ? 'اختر النكهة وأضف'
                                  : 'Choose Flavor & Add'}
                              </span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => quickAddSimpleProduct(product, 'standard')}
                                className="flex-1 py-2.5 px-3 rounded-xl bg-[#111113] hover:bg-[#27272A] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                                <span>{lang === 'ar' ? 'إضافة سريعة' : 'Quick Add'}</span>
                              </button>
                              {hasExtraSauces && (
                                <button
                                  type="button"
                                  onClick={() => setCustomizingProduct(product)}
                                  title={lang === 'ar' ? 'تخصيص مع صلصات' : 'Customize with sauces'}
                                  className="py-2.5 px-3 rounded-xl bg-[#FAFAFA] hover:bg-[#F4F4F5] text-[#111113] border border-[#E6E6E8] text-xs font-semibold cursor-pointer shrink-0"
                                >
                                  {lang === 'ar' ? 'صلصات' : 'Sauces'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Standalone Sauces Grid */}
                {filteredSauces.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-[#5C5C62] uppercase tracking-wider">
                        {lang === 'ar' ? 'الإضافات والصلصات (علبة 60 مل)' : 'Extra Sauces (60 ml)'}
                      </h3>
                      <span className="text-[11px] text-[#71717A] tabular-nums">
                        {filteredSauces.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {filteredSauces.map((sauce) => {
                        const sPrice = resolveItemPricing(
                          sauce.price ?? defaultToppingPrice,
                          promoBoard
                        );
                        const label = formatDisplayName(
                          lang === 'ar' ? sauce.nameAr : sauce.nameEn
                        );
                        const inCartQty = cart
                          .filter((c) => c.kind === 'sauce' && c.itemId === sauce.id)
                          .reduce((s, c) => s + c.quantity, 0);

                        return (
                          <button
                            key={sauce.id}
                            type="button"
                            onClick={() => quickAddSauce(sauce)}
                            className={`text-start bg-white rounded-xl border p-3 hover:border-[#111113] transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                              inCartQty > 0 ? 'border-[#111113] ring-1 ring-[#111113]/15' : 'border-[#E6E6E8]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="text-xs font-bold text-[#111113] leading-snug">
                                {label}
                              </span>
                              {inCartQty > 0 && (
                                <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#111113] text-white shrink-0">
                                  {inCartQty}×
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono-num text-xs font-bold text-[#111113] inline-flex items-baseline gap-1.5">
                                {sPrice.isDiscounted && (
                                  <bdi dir="ltr" className="text-xs font-bold text-red-600 line-through decoration-red-600 decoration-2">
                                    {formatSar(sPrice.originalPrice)}
                                  </bdi>
                                )}
                                <span className="inline-flex items-center gap-0.5">
                                  <bdi dir="ltr">{formatSar(sPrice.finalPrice)}</bdi>
                                  <SaudiRiyalSymbol className="h-[0.85em] w-auto text-[#5C5C62]" />
                                </span>
                              </span>
                              <span className="w-6 h-6 rounded-lg bg-[#111113] text-white flex items-center justify-center shrink-0">
                                <Plus className="w-3.5 h-3.5" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {filteredProducts.length === 0 && filteredSauces.length === 0 && (
                  <div className="bg-white border border-[#E6E6E8] rounded-2xl p-10 text-center space-y-2">
                    <Search className="w-8 h-8 text-[#D4D4D8] mx-auto" />
                    <div className="text-sm font-bold text-[#111113]">
                      {lang === 'ar' ? 'لا توجد أصناف مطابقة للبحث' : 'No matching items'}
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile Sticky Bottom Cart Jump Bar */}
              {totalItemsCount > 0 && (
                <div className="lg:hidden bg-white border-t border-[#E6E6E8] p-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMobilePane('cart')}
                    className="w-full py-3 px-4 rounded-xl bg-[#111113] text-white text-sm font-bold flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4" />
                      <span>
                        {lang === 'ar'
                          ? `مراجعة الطلب وإرساله (${totalItemsCount})`
                          : `Review & Submit (${totalItemsCount})`}
                      </span>
                    </span>
                    <span className="font-mono-num inline-flex items-center gap-1">
                      <bdi dir="ltr">{formatSar(finalPayableTotal)}</bdi>
                      <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* RIGHT SIDE PANEL: Cart + Customer + Loyalty + Payment + Submit */}
            <div
              className={`w-full lg:w-[410px] xl:w-[440px] bg-white border-t lg:border-t-0 lg:border-s border-[#E6E6E8] flex flex-col overflow-hidden shrink-0 ${
                mobilePane === 'catalog' ? 'hidden lg:flex' : 'flex flex-1 lg:flex-none'
              }`}
            >
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Cart Header */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F0F0F2]">
                  <div className="flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-[#111113]" />
                    <h3 className="text-sm font-bold text-[#111113]">
                      {lang === 'ar' ? 'سلة الطلب اليدوي' : 'Manual Order Cart'}
                    </h3>
                    <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-md bg-[#F4F4F5] text-[#111113]">
                      {totalItemsCount}
                    </span>
                  </div>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCart([])}
                      className="text-xs font-semibold text-[#71717A] hover:text-[#111113] cursor-pointer"
                    >
                      {lang === 'ar' ? 'تفريغ السلة' : 'Clear'}
                    </button>
                  )}
                </div>

                {/* Cart Lines */}
                {cart.length === 0 ? (
                  <div className="bg-[#FAFAFA] border border-dashed border-[#D4D4D8] rounded-xl p-5 text-center space-y-1">
                    <div className="text-xs font-bold text-[#111113]">
                      {lang === 'ar' ? 'السلة فارغة حالياً' : 'Cart is empty'}
                    </div>
                    <p className="text-[11px] text-[#71717A]">
                      {lang === 'ar'
                        ? 'اضغط على أي صنف من المنيو لإضافته فوراً.'
                        : 'Tap any menu item to add it immediately.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F0F0F2] border border-[#E6E6E8] rounded-xl bg-[#FAFAFA] px-3">
                    {cart.map((item) => {
                      const lineFinal = roundSar(item.unitPrice * item.quantity);
                      const lineOriginal = roundSar(
                        (item.originalUnitPrice ?? item.unitPrice) * item.quantity
                      );
                      const lineDiscounted = lineOriginal > lineFinal;

                      return (
                        <div key={item.cartKey} className="py-2.5 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 text-xs">
                              <div className="font-bold text-[#111113] leading-snug">
                                {item.itemId === SIGNATURE_PRODUCT_ID
                                  ? SIGNATURE_BILINGUAL_TITLE
                                  : formatDisplayName(lang === 'ar' ? item.nameAr : item.nameEn)}
                                {item.size !== 'standard' && (
                                  <span className="font-medium text-[#5C5C62] ms-1">
                                    ({item.size === 'large' ? (lang === 'ar' ? 'كبير' : 'Large') : lang === 'ar' ? 'صغير' : 'Small'})
                                  </span>
                                )}
                              </div>
                              {(item.cupChoice || item.bowlChoice) && (
                                <div className="text-[11px] text-[#5C5C62] mt-0.5">
                                  {item.cupChoice && (
                                    <span>
                                      {lang === 'ar' ? item.cupChoice.nameAr : item.cupChoice.nameEn}
                                    </span>
                                  )}
                                  {item.cupChoice && item.bowlChoice && ' · '}
                                  {item.bowlChoice && (
                                    <span>
                                      {lang === 'ar' ? item.bowlChoice.nameAr : item.bowlChoice.nameEn}
                                    </span>
                                  )}
                                </div>
                              )}
                              {item.extraSauces && item.extraSauces.length > 0 && (
                                <div className="text-[11px] text-[#5C5C62] mt-0.5">
                                  +{' '}
                                  {item.extraSauces
                                    .map((s) => (lang === 'ar' ? s.nameAr : s.nameEn))
                                    .join(lang === 'ar' ? '، ' : ', ')}
                                </div>
                              )}
                            </div>

                            <div className="font-mono-num text-xs font-bold text-[#111113] shrink-0 text-end">
                              {lineDiscounted && (
                                <div className="text-xs font-bold text-red-600 line-through decoration-red-600 decoration-2">
                                  {formatSar(lineOriginal)}
                                </div>
                              )}
                              <div className="inline-flex items-center gap-0.5">
                                <bdi dir="ltr">{formatSar(lineFinal)}</bdi>
                                <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center gap-1 bg-white border border-[#E6E6E8] rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() => updateCartQuantity(item.cartKey, -1)}
                                aria-label={lang === 'ar' ? 'تقليل' : 'Decrease'}
                                className="w-7 h-7 rounded-md hover:bg-[#F4F4F5] flex items-center justify-center text-[#111113] cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono-num w-6 text-center text-xs font-bold text-[#111113]">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateCartQuantity(item.cartKey, 1)}
                                aria-label={lang === 'ar' ? 'زيادة' : 'Increase'}
                                className="w-7 h-7 rounded-md hover:bg-[#F4F4F5] flex items-center justify-center text-[#111113] cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeCartItem(item.cartKey)}
                              aria-label={lang === 'ar' ? 'حذف الصنف' : 'Remove item'}
                              className="p-1.5 text-[#71717A] hover:text-[#111113] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Customer Name & Saudi Mobile (Loyalty) */}
                <div className="space-y-3 pt-1 border-t border-[#F0F0F2]">
                  <div>
                    <label className="block text-xs font-bold text-[#111113] mb-1">
                      {lang === 'ar' ? 'اسم العميل (اختياري)' : 'Customer Name (Optional)'}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                      <input
                        type="text"
                        maxLength={60}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder={
                          loyaltyLookup?.member?.name
                            ? loyaltyLookup.member.name
                            : lang === 'ar'
                            ? 'عميل كاشير (افتراضي)'
                            : 'Cashier Customer (default)'
                        }
                        className="w-full ps-9 pe-3 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#111113] mb-1">
                      {lang === 'ar'
                        ? 'رقم جوال العميل للولاء (اختياري)'
                        : 'Customer Mobile for Loyalty (Optional)'}
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#71717A] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                      <input
                        type="tel"
                        dir="ltr"
                        inputMode="tel"
                        maxLength={20}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="05XXXXXXXX"
                        className={`w-full ps-9 pe-3 py-2.5 text-sm font-mono-num bg-[#FAFAFA] focus:bg-white border rounded-xl focus:outline-none text-[#111113] ${
                          isPhoneInvalidPartial
                            ? 'border-amber-500 focus:border-amber-600'
                            : 'border-[#E6E6E8] focus:border-[#111113]'
                        }`}
                      />
                    </div>
                    {isPhoneInvalidPartial && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        {lang === 'ar'
                          ? 'أدخل جوالاً سعودياً صحيحاً من 10 أرقام يبدأ بـ 05.'
                          : 'Enter a valid 10-digit Saudi mobile starting with 05.'}
                      </p>
                    )}

                    {/* Live Loyalty Lookup Panel */}
                    {normalizedPhone && (
                      <div className="mt-2 rounded-xl border border-[#E6E6E8] bg-[#FAFAFA] p-3 space-y-2">
                        {loyaltyLookupLoading ? (
                          <div className="flex items-center gap-2 text-xs text-[#5C5C62]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>
                              {lang === 'ar'
                                ? 'جاري التحقق من رصيد الولاء...'
                                : 'Checking loyalty balance...'}
                            </span>
                          </div>
                        ) : loyaltyLookupError ? (
                          <div className="text-xs text-amber-800">{loyaltyLookupError}</div>
                        ) : loyaltyLookup?.exists && loyaltyLookup.member ? (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <Award className="w-4 h-4 text-emerald-700 shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-[#111113] truncate">
                                    {loyaltyLookup.member.name ||
                                      (lang === 'ar' ? 'عضو ولاء مسجل' : 'Registered Loyalty Member')}
                                  </div>
                                  <div className="text-[11px] text-[#5C5C62] tabular-nums">
                                    {lang === 'ar'
                                      ? `الأختام: ${loyaltyLookup.member.stamps} / ${loyaltyLookup.stampsRequired} · المجاني المستحق: ${loyaltyLookup.member.freeCupsAvailable}`
                                      : `Stamps: ${loyaltyLookup.member.stamps}/${loyaltyLookup.stampsRequired} · Free Rewards: ${loyaltyLookup.member.freeCupsAvailable}`}
                                  </div>
                                </div>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                                {lang === 'ar' ? 'عضو مسجل' : 'Member'}
                              </span>
                            </div>

                            {loyaltyLookup.member.freeCupsAvailable > 0 && (
                              <button
                                type="button"
                                disabled={!canRedeemFreeCup}
                                onClick={() => setRedeemFreeCup((prev) => !prev)}
                                className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-between gap-2 transition-colors ${
                                  redeemFreeCup && canRedeemFreeCup
                                    ? 'bg-emerald-700 text-white border-emerald-700 cursor-pointer'
                                    : canRedeemFreeCup
                                    ? 'bg-white text-emerald-900 border-emerald-300 hover:border-emerald-600 cursor-pointer'
                                    : 'bg-[#F4F4F5] text-[#71717A] border-[#E6E6E8] cursor-not-allowed'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <Gift className="w-4 h-4 shrink-0" />
                                  <span>
                                    {canRedeemFreeCup
                                      ? redeemFreeCup
                                        ? lang === 'ar'
                                          ? `تم تفعيل قيشا سيجنتشر المجاني (-${formatSar(effectiveSigCupPrice)} ر.س)`
                                          : `Free GEESHA'S SIGNATURE Applied (-${formatSar(effectiveSigCupPrice)} SAR)`
                                        : lang === 'ar'
                                        ? `تفعيل قيشا سيجنتشر مجاني (-${formatSar(effectiveSigCupPrice)} ر.س)`
                                        : `Redeem Free GEESHA'S SIGNATURE (-${formatSar(effectiveSigCupPrice)} SAR)`
                                      : lang === 'ar'
                                      ? 'أضف قيشا سيجنتشر للطلب لتفعيل المكافأة المجانية'
                                      : "Add GEESHA'S SIGNATURE to redeem free reward"}
                                  </span>
                                </span>
                                {redeemFreeCup && canRedeemFreeCup && <Check className="w-4 h-4 shrink-0" />}
                              </button>
                            )}

                            {pendingStampsForOrder > 0 && (
                              <div className="text-[11px] font-semibold text-emerald-800">
                                {lang === 'ar'
                                  ? `سيُضاف +${pendingStampsForOrder} ختم تلقائيًا عند تسليم الطلب.`
                                  : `+${pendingStampsForOrder} stamp(s) will be credited on delivery.`}
                              </div>
                            )}
                          </>
                        ) : loyaltyLookup && !loyaltyLookup.exists ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs font-bold text-[#111113]">
                              <UserPlus className="w-4 h-4 text-[#111113] shrink-0" />
                              <span>
                                {lang === 'ar'
                                  ? 'عميل جديد — سيُنشأ عضو ولاء تلقائيًا دون كود SMS'
                                  : 'New member — loyalty account will be created without SMS OTP'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5C5C62]">
                              {pendingStampsForOrder > 0
                                ? lang === 'ar'
                                  ? `يبدأ الولاء من هذا الطلب (+${pendingStampsForOrder} ختم عند التسليم).`
                                  : `Starts loyalty with this order (+${pendingStampsForOrder} stamp(s) on delivery).`
                                : lang === 'ar'
                                ? 'يُحفظ حسابه بالرقم والاسم، وتُحتسب الأختام على طلبات قيشا سيجنتشر عند التسليم.'
                                : "Profile saved immediately; stamps are earned on GEESHA'S SIGNATURE deliveries."}
                            </p>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Payment Method & Payment Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="text-xs font-bold text-[#111113] mb-1.5">
                        {lang === 'ar' ? 'طريقة الدفع' : 'Payment Method'}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('card')}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            paymentMethod === 'card'
                              ? 'bg-[#111113] text-white border-[#111113]'
                              : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                          }`}
                        >
                          <CreditCard className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'ar' ? 'شبكة' : 'Card'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('cash')}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            paymentMethod === 'cash'
                              ? 'bg-[#111113] text-white border-[#111113]'
                              : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                          }`}
                        >
                          <Banknote className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'ar' ? 'كاش' : 'Cash'}</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-bold text-[#111113] mb-1.5">
                        {lang === 'ar' ? 'حالة الدفع' : 'Payment Status'}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPaymentStatus('paid')}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                            paymentStatus === 'paid'
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'ar' ? 'مدفوع' : 'Paid'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentStatus('on_pickup')}
                          className={`py-2.5 px-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                            paymentStatus === 'on_pickup'
                              ? 'bg-[#111113] text-white border-[#111113]'
                              : 'bg-[#FAFAFA] text-[#5C5C62] border-[#E6E6E8] hover:border-[#111113] hover:text-[#111113]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'ar' ? 'عند الاستلام' : 'On Pickup'}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Notes */}
                  <div>
                    <label className="block text-xs font-bold text-[#111113] mb-1">
                      {lang === 'ar' ? 'ملاحظة الطلب (اختياري)' : 'Order Note (Optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={250}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={
                        lang === 'ar'
                          ? 'مثال: بدون ثلج، صلصة جانبية...'
                          : 'e.g. No ice, sauce on the side...'
                      }
                      className="w-full px-3 py-2.5 text-sm bg-[#FAFAFA] focus:bg-white border border-[#E6E6E8] focus:border-[#111113] rounded-xl focus:outline-none text-[#111113]"
                    />
                  </div>
                </div>
              </div>

              {/* Sticky Checkout Totals & Submit */}
              <div className="border-t border-[#E6E6E8] bg-[#FAFAFA] p-4 space-y-3 shrink-0">
                <div className="space-y-1.5 text-xs">
                  {launchSavings > 0 && (
                    <>
                      <div className="flex items-center justify-between text-[#5C5C62]">
                        <span>{lang === 'ar' ? 'المجموع قبل الخصم' : 'Subtotal before discount'}</span>
                        <span className="font-mono-num font-bold text-red-600 line-through decoration-red-600 decoration-2 inline-flex items-center gap-1">
                          <bdi dir="ltr">{formatSar(subtotalBeforeDiscount)}</bdi>
                          <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                        </span>
                      </div>
                      <div className="flex items-center justify-between font-bold text-emerald-700">
                        <span>
                          {lang === 'ar'
                            ? `${LAUNCH_CAMPAIGN_LABEL.ar} (خصم ${activeLaunchPct}%)`
                            : `${LAUNCH_CAMPAIGN_LABEL.en} (${activeLaunchPct}% OFF)`}
                        </span>
                        <span className="font-mono-num inline-flex items-center gap-1">
                          <bdi dir="ltr">-{formatSar(launchSavings)}</bdi>
                          <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                        </span>
                      </div>
                    </>
                  )}

                  {loyaltyDiscountAmount > 0 && (
                    <div className="flex items-center justify-between font-bold text-emerald-700">
                      <span>
                        {lang === 'ar'
                          ? 'مكافأة ولاء (قيشا سيجنتشر مجاني)'
                          : "Loyalty Reward (Free GEESHA'S SIGNATURE)"}
                      </span>
                      <span className="font-mono-num inline-flex items-center gap-1">
                        <bdi dir="ltr">-{formatSar(loyaltyDiscountAmount)}</bdi>
                        <SaudiRiyalSymbol className="h-[0.9em] w-auto" />
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-[#E6E6E8]">
                    <span className="text-sm font-bold text-[#111113]">
                      {lang === 'ar' ? 'الإجمالي المستحق' : 'Total Due'}
                    </span>
                    <div className="font-mono-num text-xl font-bold text-[#111113] inline-flex items-baseline gap-2">
                      {subtotalBeforeDiscount > finalPayableTotal && (
                        <bdi dir="ltr" className="text-base font-bold text-red-600 line-through decoration-red-600 decoration-2">
                          {formatSar(subtotalBeforeDiscount)}
                        </bdi>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <bdi dir="ltr">{formatSar(finalPayableTotal)}</bdi>
                        <SaudiRiyalSymbol className="h-[0.78em] w-auto text-[#5C5C62]" />
                      </span>
                    </div>
                  </div>
                </div>

                {submitError && (
                  <div className="p-2.5 rounded-xl bg-[#111113] text-white text-xs flex items-start gap-2 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting || cart.length === 0 || isPhoneInvalidPartial}
                  onClick={() => void handleSubmit()}
                  className="w-full py-3.5 px-4 rounded-xl bg-[#111113] hover:bg-[#27272A] disabled:opacity-50 text-white text-sm font-bold transition-colors cursor-pointer flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{lang === 'ar' ? 'جاري تسجيل الطلب...' : 'Creating order...'}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {lang === 'ar' ? 'إرسال الطلب للطلبات الواردة' : 'Submit Cashier Order'}
                      </span>
                      {cart.length > 0 && (
                        <span className="font-mono-num inline-flex items-center gap-1">
                          · <bdi dir="ltr">{formatSar(finalPayableTotal)}</bdi>
                          <SaudiRiyalSymbol className="h-[0.88em] w-auto" />
                        </span>
                      )}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Product Customization Modal (layered above POS workspace at z-[70]) */}
      <ProductDetailModal
        product={customizingProduct}
        category={categories.find((c) => c.id === customizingProduct?.categoryId)}
        products={availableProducts}
        modifiers={activeModifiers}
        defaultToppingPrice={defaultToppingPrice}
        promoBoard={promoBoard}
        lang={lang}
        orderingEnabled
        zIndexClass="z-[70]"
        onAddToCart={addItemToCart}
        onClose={() => setCustomizingProduct(null)}
      />
    </>
  );
}

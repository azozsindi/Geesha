export type Language = 'ar' | 'en';

export type AppView = 'menu' | 'qr' | 'cashier' | 'admin' | 'not-found';

export type ModifierType = 'flavor' | 'topping' | 'option';

export type MenuTimestamp = string | number | null;

export interface AdminUser {
  uid: string;
  username: string;
}

export interface AdminAuthStatus {
  configured: boolean;
  usesEnvCredentials: boolean;
  defaultUsername: string;
}

export const SCHEMA_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  ID_MAX: 128,
  CATEGORY_NAME_MAX: 100,
  CATEGORY_SUBTITLE_MAX: 160,
  PRODUCT_NAME_MAX: 120,
  PRODUCT_DESC_MAX: 400,
  MODIFIER_NAME_MAX: 100,
  MODIFIER_PRODUCT_IDS_MAX: 30,
  IMAGE_URL_MAX: 150000,
  PRICE_MAX: 100000,
  VOLUME_MAX: 10000,
} as const;

export const OFFICIAL_LOGO_PATH = '/assets/brand/logo-transparent.webp';
export const OFFICIAL_LOGO_FALLBACK_PATH = '/assets/brand/logo-transparent.png';

export interface MenuCategory {
  id: string;
  nameAr: string;
  nameEn: string;
  subtitleAr: string;
  subtitleEn: string;
  imageUrl: string;
  sortOrder: number;
  visible: boolean;
  ownerUid: string;
  createdAt?: MenuTimestamp;
  updatedAt?: MenuTimestamp;
}

export interface MenuProduct {
  id: string;
  categoryId: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: number | null;
  largePrice?: number | null;
  smallSizeLabel?: string;
  largeSizeLabel?: string;
  volumeMl: number | null;
  volumeApprox: boolean;
  imageUrl: string;
  isPlaceholderImage: boolean;
  available: boolean;
  visible: boolean;
  isApproved: boolean;
  needsNameReview: boolean;
  supportsModifiers: boolean;
  sortOrder: number;
  ownerUid: string;
  createdAt?: MenuTimestamp;
  updatedAt?: MenuTimestamp;
}

export interface MenuModifier {
  id: string;
  type: ModifierType;
  nameAr: string;
  nameEn: string;
  price: number | null;
  productIds: string[];
  imageUrl?: string;
  active: boolean;
  isApproved: boolean;
  sortOrder: number;
  ownerUid: string;
  createdAt?: MenuTimestamp;
  updatedAt?: MenuTimestamp;
}

export type PromoTheme = 'obsidian' | 'ivory' | 'emerald' | 'amber';

export type PromoCtaTargetType = 'none' | 'category' | 'product';

export interface PromoSlide {
  id: string;
  active: boolean;
  eyebrowAr: string;
  eyebrowEn: string;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  highlightAr?: string;
  highlightEn?: string;
  validUntilAr?: string;
  validUntilEn?: string;
  ctaLabelAr?: string;
  ctaLabelEn?: string;
  ctaTargetType?: PromoCtaTargetType;
  ctaTargetId?: string;
  imageUrl?: string;
  theme: PromoTheme;
}

export type PromoTickerSpeed = 'slow' | 'normal' | 'fast';

export interface PromoBoardConfig {
  enabled: boolean;
  showShowcaseBoard?: boolean;
  tickerEnabled?: boolean;
  tickerTextAr?: string;
  tickerTextEn?: string;
  tickerSpeed?: PromoTickerSpeed;
  autoRotateSec: number;
  slides: PromoSlide[];
  launchDiscountEnabled?: boolean;
  launchDiscountPercent?: number;
  keptPriceModeEnabled?: boolean;
  keptSignaturePrice?: number;
}

export interface MenuSettings {
  storeNameAr: string;
  storeNameEn: string;
  currency: 'SAR';
  defaultToppingPrice: number;
  publishedVersion: number;
  hasUnpublishedChanges: boolean;
  lastPublishedAt?: MenuTimestamp;
  updatedBy: string;
  updatedAt?: MenuTimestamp;
  contactPhone?: string;
  whatsappNumber?: string;
  locationAr?: string;
  locationEn?: string;
  mapsUrl?: string;
  workingHoursAr?: string;
  workingHoursEn?: string;
  instagramHandle?: string;
  tiktokHandle?: string;
  snapchatHandle?: string;
  autoPrintThermalReceipt?: boolean;
  promoBoard?: PromoBoardConfig;
}

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'completed' | 'cancelled';

export type OrderItemSize = 'standard' | 'small' | 'large';

export interface OrderChoiceRef {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface OrderSauceRef {
  id: string;
  nameAr: string;
  nameEn: string;
  price: number;
  originalPrice?: number;
}

export interface OrderLineItem {
  lineId: string;
  kind: 'product' | 'sauce';
  itemId: string;
  nameAr: string;
  nameEn: string;
  size: OrderItemSize;
  sizeLabel?: string;
  cupChoice?: OrderChoiceRef | null;
  bowlChoice?: OrderChoiceRef | null;
  extraSauces?: OrderSauceRef[];
  unitPrice: number;
  originalUnitPrice?: number;
  quantity: number;
  lineTotal: number;
  originalLineTotal?: number;
}

export interface LoyaltyMemberProfile {
  phone: string;
  name: string;
  stamps: number;
  stampsRequired: number;
  freeCupsAvailable: number;
  totalSignatureCupsEarned: number;
  totalFreeCupsRedeemed: number;
  joinedAt: string;
  updatedAt: string;
}

export interface LoyaltyConfigStatus {
  configured: boolean;
  mode: 'live' | 'test' | 'unconfigured';
}

export type OrderSource = 'menu' | 'cashier';

export type OrderPaymentMethod = 'cash' | 'card';

export type OrderPaymentStatus = 'paid' | 'on_pickup';

export type CancellationReasonCode =
  | 'customer_request'
  | 'item_unavailable'
  | 'duplicate_order'
  | 'wrong_order'
  | 'no_show'
  | 'other';

export interface OrderCancellationInfo {
  reasonCode: CancellationReasonCode;
  reasonText: string;
  cancelledAt: string;
  cancelledBy: string;
}

export type RefundReasonCode =
  | 'order_cancelled'
  | 'customer_dissatisfied'
  | 'item_missing'
  | 'duplicate_charge'
  | 'other';

export interface OrderRefundRecord {
  id: string;
  amount: number;
  method: OrderPaymentMethod;
  reasonCode: RefundReasonCode;
  reasonText: string;
  refundedAt: string;
  refundedBy: string;
}

export type OrderAuditEventType = 'cancellation' | 'refund';

export interface OrderAuditEvent {
  id: string;
  type: OrderAuditEventType;
  orderId: string;
  orderNumber: number;
  customerName: string;
  orderTotal: number;
  reasonCode: string;
  reasonText: string;
  performedAt: string;
  performedBy: string;
  refundAmount?: number;
  refundMethod?: OrderPaymentMethod;
}

export interface CancelOrderDetails {
  reasonCode: CancellationReasonCode;
  reasonText: string;
}

export interface RecordOrderRefundPayload {
  amount: number;
  method: OrderPaymentMethod;
  reasonCode: RefundReasonCode;
  reasonText: string;
}

export interface CustomerOrder {
  id: string;
  orderNumber: number;
  orderSource?: OrderSource;
  paymentMethod?: OrderPaymentMethod;
  paymentStatus?: OrderPaymentStatus;
  customerName: string;
  customerPhone: string;
  notes: string;
  items: OrderLineItem[];
  subtotalBeforeDiscount?: number;
  launchDiscountPercent?: number;
  launchDiscountAmount?: number;
  launchCampaignLabelAr?: string;
  launchCampaignLabelEn?: string;
  totalAmount: number;
  currency: 'SAR';
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  hasPushSubscription?: boolean;
  loyaltyMemberPhone?: string;
  loyaltyPendingStamps?: number;
  loyaltyStampsCredited?: boolean;
  loyaltyRedeemedFreeCups?: number;
  loyaltyDiscountAmount?: number;
  loyaltyFreeCupRefunded?: boolean;
  cancellation?: OrderCancellationInfo;
  refunds?: OrderRefundRecord[];
  refundedAmount?: number;
}

export interface CartItem {
  cartKey: string;
  kind: 'product' | 'sauce';
  itemId: string;
  nameAr: string;
  nameEn: string;
  size: OrderItemSize;
  sizeLabel?: string;
  cupChoice?: OrderChoiceRef | null;
  bowlChoice?: OrderChoiceRef | null;
  extraSauces?: OrderSauceRef[];
  unitPrice: number;
  originalUnitPrice?: number;
  quantity: number;
}

export interface CreateOrderItemInput {
  kind: 'product' | 'sauce';
  itemId: string;
  size?: OrderItemSize;
  cupModifierId?: string;
  bowlModifierId?: string;
  sauceIds?: string[];
  quantity: number;
}

export interface CreateOrderPayload {
  customerName: string;
  customerPhone: string;
  notes?: string;
  items: CreateOrderItemInput[];
  redeemFreeSignatureCup?: boolean;
}

export interface CreateManualOrderPayload {
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  items: CreateOrderItemInput[];
  redeemFreeSignatureCup?: boolean;
}

export interface SubmittedOrderReceipt {
  order: CustomerOrder;
  trackingToken: string;
  loyaltyMember?: LoyaltyMemberProfile | null;
}



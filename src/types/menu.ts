export type Language = 'ar' | 'en';

export type AppView = 'menu' | 'qr' | 'cashier' | 'admin';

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

export const OFFICIAL_LOGO_PATH =
  '/assets/aistudio/WhatsApp_Image_2026-12-02_at_12.25.19_AM_9b1b252f.jpeg';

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
  active: boolean;
  isApproved: boolean;
  sortOrder: number;
  ownerUid: string;
  createdAt?: MenuTimestamp;
  updatedAt?: MenuTimestamp;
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
}

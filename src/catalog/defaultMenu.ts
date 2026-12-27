import type { MenuCategory, MenuModifier, MenuProduct, MenuSettings } from '../types/menu';

/**
 * Official Geesha's Bite / قيشا بايتز QR Food Truck Menu
 * Transcribed verbatim from the owner's official menu PDF:
 *
 * - قيشا سيجنتشر (GEESHA'S SIGNATURE): الكاسة 700 مل / الصحن 500 مل — السعر الأساسي = 30 SAR (24 SAR بعد خصم 20%)
 *   - الكوب: كركدية / موهيتو انريجي / آيس تي
 *   - الصحن: بان كيك / لحوح / بطاطس
 * - مشروبات (Beverages — 500 ml): كركدية 24 SAR, آيس تي 24 SAR, موهيتو انريجي 24 SAR
 *   - Includes Caffeine / Energy Drinks Important Notice
 * - مخبوزات وموالح (Baked Goods & Savories — Small 20 oz / Large 26 oz):
 *   - لحوح: 8 / 12 SAR
 *   - بطاطس: 8 / 13 SAR
 *   - بان كيك: 12 / 16 SAR
 * - التشيز كيك (Cheesecake — 350 ml): 23 SAR
 * - علب الصلصات (Sauce Cups — 60 ml): 3 SAR (10 official sauces)
 * - Full Allergen Information Notice
 */

const IMG = {
  signature: '/assets/menu/prod_signature.webp',
  signatureCupEmpty: '/assets/menu/prod_signature.webp',
  hibiscus: '/assets/menu/prod_drink_hibiscus.webp',
  icedTea: '/assets/menu/prod_drink_ice_tea.webp',
  mojito: '/assets/menu/prod_drink_mojito.webp',
  karak: '/assets/menu/geesha-bite-karak-tea.webp',
  fries: '/assets/menu/prod_snack_fries.webp',
  lahoh: '/assets/menu/prod_snack_lahoh.webp',
  pancake: '/assets/menu/prod_snack_pancake.webp',
  cheesecake: '/assets/menu/prod_special_cheesecake.webp',
} as const;

export const OFFICIAL_SIGNATURE_CUP_PHOTO = IMG.signature;
export const OFFICIAL_SIGNATURE_EMPTY_PHOTO = IMG.signatureCupEmpty;

export type SignatureCupKey = 'hibiscus' | 'mojito' | 'iced_tea';
export type SignatureBowlKey = 'fries' | 'lahoh' | 'pancake';

/**
 * Verified 3x3 real 2-in-1 GEESHA'S SIGNATURE (قيشا سيجنتشر) combo photos (4:5 portrait WebP):
 * Every combination of (Drink in Cup) x (Dish in Bowl) in the actual stacked container.
 */
export const SIGNATURE_COMBO_IMAGES: Record<SignatureCupKey, Record<SignatureBowlKey, string>> = {
  hibiscus: {
    fries: '/assets/menu/combo_hibiscus_fries.webp',
    lahoh: '/assets/menu/combo_hibiscus_lahoh.webp',
    pancake: '/assets/menu/combo_hibiscus_pancake.webp',
  },
  mojito: {
    fries: '/assets/menu/combo_mojito_fries.webp',
    lahoh: '/assets/menu/combo_mojito_lahoh.webp',
    pancake: '/assets/menu/combo_mojito_pancake.webp',
  },
  iced_tea: {
    fries: '/assets/menu/combo_iced_tea_fries.webp',
    lahoh: '/assets/menu/combo_iced_tea_lahoh.webp',
    pancake: '/assets/menu/combo_iced_tea_pancake.webp',
  },
};

/**
 * Unified 600x600 studio WebP thumbnails for all 10 official 60 ml sauces.
 */
export const DEFAULT_SAUCE_IMAGES: Record<string, string> = {
  mod_sauce_chocolate: '/assets/menu/sauces/mod_sauce_chocolate.webp',
  mod_sauce_strawberry: '/assets/menu/sauces/mod_sauce_strawberry.webp',
  mod_sauce_cheese: '/assets/menu/sauces/mod_sauce_cheese.webp',
  mod_sauce_garlic: '/assets/menu/sauces/mod_sauce_garlic.webp',
  mod_sauce_shatta: '/assets/menu/sauces/mod_sauce_shatta.webp',
  mod_sauce_ketchup: '/assets/menu/sauces/mod_sauce_ketchup.webp',
  mod_sauce_hilbah: '/assets/menu/sauces/mod_sauce_hilbah.webp',
  mod_sauce_humar: '/assets/menu/sauces/mod_sauce_humar.webp',
  mod_sauce_spicy_chili: '/assets/menu/sauces/mod_sauce_spicy_chili.webp',
  mod_sauce_green_cilantro: '/assets/menu/sauces/mod_sauce_green_cilantro.webp',
};

export const ALL_SIGNATURE_COMBO_URLS: string[] = Object.values(SIGNATURE_COMBO_IMAGES).flatMap(
  (bowls) => Object.values(bowls)
);

export function resolveSignatureCupKey(mod?: MenuModifier | null): SignatureCupKey | null {
  if (!mod) return null;
  if (mod.id === 'mod_sig_cup_hibiscus') return 'hibiscus';
  if (mod.id === 'mod_sig_cup_mojito') return 'mojito';
  if (mod.id === 'mod_sig_cup_iced_tea' || mod.id === 'mod_sig_cup_iced_tea_passion') {
    return 'iced_tea';
  }
  const combined = `${mod.nameAr} ${mod.nameEn}`.toLowerCase();
  if (combined.includes('كركد') || combined.includes('hibiscus')) return 'hibiscus';
  if (combined.includes('موهيتو') || combined.includes('mojito')) return 'mojito';
  if (
    combined.includes('آيس تي') ||
    combined.includes('ايس تي') ||
    combined.includes('iced tea') ||
    combined.includes('ice tea')
  ) {
    return 'iced_tea';
  }
  return null;
}

export function resolveSignatureBowlKey(mod?: MenuModifier | null): SignatureBowlKey | null {
  if (!mod) return null;
  if (mod.id === 'mod_sig_bowl_fries') return 'fries';
  if (mod.id === 'mod_sig_bowl_lahoh') return 'lahoh';
  if (mod.id === 'mod_sig_bowl_pancake') return 'pancake';
  const combined = `${mod.nameAr} ${mod.nameEn}`.toLowerCase();
  if (combined.includes('بطاطس') || combined.includes('fries') || combined.includes('potato')) {
    return 'fries';
  }
  if (combined.includes('لحوح') || combined.includes('lahoh')) return 'lahoh';
  if (combined.includes('بان كيك') || combined.includes('بانكيك') || combined.includes('pancake')) {
    return 'pancake';
  }
  return null;
}

/**
 * Resolves the single unified stacked Signature Cup photo matching the active (cup + bowl) pair.
 * Changing the cup preserves the bowl; changing the bowl preserves the cup.
 */
export function resolveSignatureComboImage(
  cupMod?: MenuModifier | null,
  bowlMod?: MenuModifier | null,
  fallbackUrl: string = IMG.signature
): string {
  const cupKey = cupMod ? resolveSignatureCupKey(cupMod) : 'hibiscus';
  const bowlKey = bowlMod ? resolveSignatureBowlKey(bowlMod) : 'pancake';
  if (cupKey && bowlKey) {
    return SIGNATURE_COMBO_IMAGES[cupKey][bowlKey];
  }
  return fallbackUrl;
}

export const DEFAULT_PRODUCT_IMAGES: Record<string, string> = {
  prod_signature: IMG.signature,
  prod_drink_hibiscus: IMG.hibiscus,
  prod_drink_ice_tea: IMG.icedTea,
  prod_drink_mojito: IMG.mojito,
  prod_drink_karak: IMG.karak,
  prod_my694ldr_b3ef8c34: IMG.karak,
  prod_snack_lahoh: IMG.lahoh,
  prod_snack_fries: IMG.fries,
  prod_snack_pancake: IMG.pancake,
  prod_special_cheesecake: IMG.cheesecake,
};

export const MODIFIER_LINKED_PRODUCT_IDS: Record<string, string> = {
  mod_sig_cup_hibiscus: 'prod_drink_hibiscus',
  mod_sig_cup_mojito: 'prod_drink_mojito',
  mod_sig_cup_iced_tea: 'prod_drink_ice_tea',
  mod_sig_cup_iced_tea_passion: 'prod_drink_ice_tea',
  mod_sig_bowl_pancake: 'prod_snack_pancake',
  mod_sig_bowl_lahoh: 'prod_snack_lahoh',
  mod_sig_bowl_fries: 'prod_snack_fries',
};

/**
 * Resolves the best existing photo for a modifier choice (cup, bowl, flavor, or sauce).
 * Priority: modifier's own custom imageUrl -> linked live product image -> keyword match -> fallback.
 */
export function resolveModifierImage(
  mod: MenuModifier | undefined | null,
  products: MenuProduct[] = []
): string {
  if (!mod) return '';
  if (mod.imageUrl && mod.imageUrl.trim()) {
    return mod.imageUrl.trim();
  }

  if (DEFAULT_SAUCE_IMAGES[mod.id]) {
    return DEFAULT_SAUCE_IMAGES[mod.id];
  }

  const pickProductImage = (productId: string): string => {
    const live = products.find((p) => p.id === productId);
    if (live && live.imageUrl && !live.isPlaceholderImage) {
      return live.imageUrl;
    }
    return DEFAULT_PRODUCT_IMAGES[productId] || '';
  };

  const directProductId = MODIFIER_LINKED_PRODUCT_IDS[mod.id];
  if (directProductId) {
    const found = pickProductImage(directProductId);
    if (found) return found;
  }

  const combined = `${mod.nameAr} ${mod.nameEn}`.toLowerCase();
  if (combined.includes('كركد') || combined.includes('hibiscus')) {
    return pickProductImage('prod_drink_hibiscus');
  }
  if (combined.includes('موهيتو') || combined.includes('mojito')) {
    return pickProductImage('prod_drink_mojito');
  }
  if (combined.includes('آيس تي') || combined.includes('ايس تي') || combined.includes('iced tea')) {
    return pickProductImage('prod_drink_ice_tea');
  }
  if (combined.includes('بان كيك') || combined.includes('pancake')) {
    return pickProductImage('prod_snack_pancake');
  }
  if (combined.includes('لحوح') || combined.includes('lahoh')) {
    return pickProductImage('prod_snack_lahoh');
  }
  if (combined.includes('بطاطس') || combined.includes('fries')) {
    return pickProductImage('prod_snack_fries');
  }
  if (combined.includes('تشيز كيك') || combined.includes('cheesecake')) {
    return pickProductImage('prod_special_cheesecake');
  }

  return '';
}

export const OFFICIAL_ALLERGEN_LIST: { ar: string; en: string }[] = [
  { ar: 'القمح والجلوتين', en: 'Wheat & Gluten' },
  { ar: 'الحليب ومشتقاته', en: 'Milk & Dairy' },
  { ar: 'البيض', en: 'Eggs' },
  { ar: 'الفول السوداني', en: 'Peanuts' },
  { ar: 'الصويا', en: 'Soy' },
  { ar: 'المكسرات', en: 'Tree Nuts' },
  { ar: 'السمسم', en: 'Sesame' },
];

export const PRODUCT_ALLERGENS_META: Record<string, { ar: string; en: string }> = {
  prod_signature: {
    ar: 'قد يحتوي حسب اختيار الصحن على القمح والجلوتين، الحليب ومشتقاته، البيض، أو الفول السوداني',
    en: 'Depending on bowl choice, may contain Wheat & Gluten, Milk & Dairy, Eggs, or Peanuts',
  },
  prod_drink_hibiscus: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية (قد يحتوي على آثار بسبب التحضير المشترك)',
    en: 'Free of major allergens (may contain traces from shared preparation)',
  },
  prod_drink_ice_tea: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية · يحتوي على الكافيين (قد يحتوي على آثار بسبب التحضير المشترك)',
    en: 'Free of major allergens · Contains caffeine (may contain traces from shared preparation)',
  },
  prod_drink_mojito: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية · يحتوي على الكافيين ومكونات مشروب الطاقة',
    en: 'Free of major allergens · Contains caffeine & energy drink ingredients',
  },
  prod_drink_karak: {
    ar: 'الحليب ومشتقاته',
    en: 'Milk & Dairy',
  },
  prod_my694ldr_b3ef8c34: {
    ar: 'الحليب ومشتقاته',
    en: 'Milk & Dairy',
  },
  prod_special_cheesecake: {
    ar: 'البيض، الحليب ومشتقاته، القمح والجلوتين',
    en: 'Eggs, Milk & Dairy, Wheat & Gluten',
  },
  prod_snack_fries: {
    ar: 'الفول السوداني (زيت فول سوداني)',
    en: 'Peanuts (peanut oil)',
  },
  prod_snack_lahoh: {
    ar: 'القمح والجلوتين',
    en: 'Wheat & Gluten',
  },
  prod_snack_pancake: {
    ar: 'الحليب ومشتقاته، القمح والجلوتين، البيض',
    en: 'Milk & Dairy, Wheat & Gluten, Eggs',
  },
};

export function isKarakTeaProduct(
  product?: Pick<MenuProduct, 'id' | 'nameAr' | 'nameEn'> | null
): boolean {
  if (!product) return false;
  if (product.id === 'prod_drink_karak' || product.id === 'prod_my694ldr_b3ef8c34') {
    return true;
  }
  const combined = `${product.nameAr || ''} ${product.nameEn || ''}`.trim();
  if (!combined || /كركد|hibiscus/i.test(combined)) return false;
  return /(?:شاي|شاهي)\s*كرك|\bkarak\b|(?:^|\s)كرك(?:$|\s)/i.test(combined);
}

export function resolveProductAllergens(
  product?: Pick<MenuProduct, 'id' | 'nameAr' | 'nameEn'> | null
): { ar: string; en: string } | undefined {
  if (!product) return undefined;
  if (PRODUCT_ALLERGENS_META[product.id]) {
    return PRODUCT_ALLERGENS_META[product.id];
  }
  if (isKarakTeaProduct(product)) {
    return PRODUCT_ALLERGENS_META.prod_drink_karak;
  }
  return undefined;
}

export function resolveProductImageAlt(
  product: Pick<MenuProduct, 'id' | 'nameAr' | 'nameEn'>,
  fallbackTitle: string,
  lang: 'ar' | 'en'
): string {
  if (isKarakTeaProduct(product)) {
    return lang === 'ar'
      ? 'شاهي كرك عدني — قيشا بايتز'
      : "Karak Tea (Shahi Karak) — Geesha's Bite";
  }
  return fallbackTitle;
}

export const SAUCE_ALLERGENS_META: Record<string, { ar: string; en: string }> = {
  mod_sauce_chocolate: {
    ar: 'الحليب ومشتقاته، الصويا',
    en: 'Milk & Dairy, Soy',
  },
  mod_sauce_strawberry: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية (قد يحتوي على آثار بسبب التحضير المشترك)',
    en: 'Free of major allergens (may contain traces from shared preparation)',
  },
  mod_sauce_cheese: {
    ar: 'الحليب ومشتقاته، القمح والجلوتين',
    en: 'Milk & Dairy, Wheat & Gluten',
  },
  mod_sauce_garlic: {
    ar: 'البيض',
    en: 'Eggs',
  },
  mod_sauce_shatta: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية · يحتوي على فلفل حار (قد يحتوي على آثار الكبريتيت)',
    en: 'Free of major allergens · Contains chili pepper (may contain traces of sulfites)',
  },
  mod_sauce_ketchup: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية (قد يحتوي على آثار الكرفس أو الكبريتيت)',
    en: 'Free of major allergens (may contain traces of celery or sulfites)',
  },
  mod_sauce_hilbah: {
    ar: 'الحليب ومشتقاته',
    en: 'Milk & Dairy',
  },
  mod_sauce_humar: {
    ar: 'الحليب ومشتقاته',
    en: 'Milk & Dairy',
  },
  mod_sauce_spicy_chili: {
    ar: 'البيض',
    en: 'Eggs',
  },
  mod_sauce_green_cilantro: {
    ar: 'خالٍ من مسببات الحساسية الرئيسية (قد يحتوي على آثار بسبب التحضير المشترك)',
    en: 'Free of major allergens (may contain traces from shared preparation)',
  },
};

export const SAUCE_INGREDIENTS_META: Record<string, { ar: string; en: string }> = {
  mod_sauce_chocolate: {
    ar: 'صوص شوكولاتة غني وكريمي، مثالي للبان كيك والتشيز كيك',
    en: 'Rich & creamy chocolate sauce, ideal for pancakes & cheesecake',
  },
  mod_sauce_strawberry: {
    ar: 'صوص فراولة حلو بنكهة فاكهية منعشة',
    en: 'Sweet fruity strawberry drizzle',
  },
  mod_sauce_cheese: {
    ar: 'صوص جبن كريمي دافئ يناسب البطاطس واللحوح',
    en: 'Warm creamy cheese sauce for fries & lahoh',
  },
  mod_sauce_garlic: {
    ar: 'ثومية كريمية ناعمة محضّرة بطابعنا الخاص',
    en: 'Smooth house-style creamy garlic dip',
  },
  mod_sauce_shatta: {
    ar: 'صوص شطة كلاسيكي بنكهة حارة متوازنة',
    en: 'Classic balanced hot sauce',
  },
  mod_sauce_ketchup: {
    ar: 'كاتشب طماطم كلاسيكي',
    en: 'Classic tomato ketchup',
  },
  mod_sauce_hilbah: {
    ar: 'صوص حلبة تقليدي بقوام ناعم ولمسة ليمون',
    en: 'Traditional smooth hilbah sauce with a zesty hint of lemon',
  },
  mod_sauce_humar: {
    ar: 'صوص حُمر تمر هندي بنكهة حامضة وحرارة خفيفة',
    en: 'Tangy tamarind humar sauce with mild heat',
  },
  mod_sauce_spicy_chili: {
    ar: 'صوص فلفل حار منعش لعشّاق النكهة القوية',
    en: 'Zesty fiery chili dip for heat lovers',
  },
  mod_sauce_green_cilantro: {
    ar: 'الصوص الأخضر المنعش بالأعشاب والليمون',
    en: 'Fresh herby green sauce with zesty lemon',
  },
};

export const SIGNATURE_CHOICE_INGREDIENTS_META: Record<string, { ar: string; en: string }> = {
  mod_sig_cup_hibiscus: {
    ar: 'كركدية بارد ومنعش بلمسة رمان وليمون',
    en: 'Chilled refreshing hibiscus with a hint of pomegranate & lemon',
  },
  mod_sig_cup_mojito: {
    ar: 'موهيتو منعش بمشروب الطاقة والليمون والنعناع (يحتوي على الكافيين)',
    en: 'Refreshing energy drink mojito with lime & mint (contains caffeine)',
  },
  mod_sig_cup_iced_tea: {
    ar: 'شاي مثلج بارد بنكهة الخوخ المنعشة',
    en: 'Chilled iced tea with refreshing peach flavor',
  },
  mod_sig_cup_iced_tea_passion: {
    ar: 'شاي مثلج بارد بنكهة الباشن فروت الاستوائية',
    en: 'Chilled iced tea with tropical passion fruit flavor',
  },
  mod_icetea_peach: {
    ar: 'شاي مثلج بارد بنكهة الخوخ المنعشة',
    en: 'Chilled iced tea infused with refreshing peach flavor',
  },
  mod_icetea_passion_fruit: {
    ar: 'شاي مثلج بارد بنكهة الباشن فروت الاستوائية',
    en: 'Chilled iced tea infused with tropical passion fruit flavor',
  },
  mod_sig_bowl_pancake: {
    ar: 'ميني بان كيك طازج وطري محضّر يومياً',
    en: 'Freshly made fluffy mini pancakes',
  },
  mod_sig_bowl_lahoh: {
    ar: 'لحوح طازج محضّر بالطريقة التقليدية',
    en: 'Fresh traditional lahoh',
  },
  mod_sig_bowl_fries: {
    ar: 'مكعبات بطاطس مقرمشة ومتبّلة',
    en: 'Crispy seasoned potato cubes',
  },
};

export function buildDailySpecialCategory(ownerUid = 'system'): MenuCategory {
  return {
    id: 'cat_daily_special',
    nameAr: 'طبخة قيشا اليوم',
    nameEn: "Geesha's Daily Special",
    subtitleAr: 'طبق اليوم المحضّر طازجاً بكمية محدودة',
    subtitleEn: 'Freshly prepared today in limited quantities',
    imageUrl: '',
    sortOrder: 4,
    visible: true,
    ownerUid,
  };
}

export function buildDefaultCategories(ownerUid = 'system'): MenuCategory[] {
  return [
    {
      id: 'cat_signature',
      nameAr: 'قيشا سيجنتشر',
      nameEn: "GEESHA'S SIGNATURE",
      subtitleAr: '700 مل + صحن من اختيارك',
      subtitleEn: '700 ml + Bowl of your choice',
      imageUrl: IMG.signature,
      sortOrder: 1,
      visible: true,
      ownerUid,
    },
    {
      id: 'cat_drinks',
      nameAr: 'المشروبات',
      nameEn: 'Beverages',
      subtitleAr: 'كركدية · آيس تي · موهيتو إنرجي 500 مل — شاي كرك عدني 300 مل',
      subtitleEn: 'Hibiscus · Iced Tea · Energy Mojito 500 ml — Adeni Karak Tea 300 ml',
      imageUrl: IMG.hibiscus,
      sortOrder: 2,
      visible: true,
      ownerUid,
    },
    {
      id: 'cat_snacks',
      nameAr: 'لقمتنا',
      nameEn: 'Bites',
      subtitleAr: 'لحوح · بطاطس · بان كيك (صغير / كبير) · تشيز كيك',
      subtitleEn: 'Lahoh · Fries · Pancake (Small / Large) · Cheesecake',
      imageUrl: IMG.lahoh,
      sortOrder: 3,
      visible: true,
      ownerUid,
    },
    buildDailySpecialCategory(ownerUid),
    {
      id: 'cat_toppings',
      nameAr: 'الإضافات',
      nameEn: 'Extras',
      subtitleAr: 'علب الصلصات (60 مل) — سعر العلبة 3 ريال',
      subtitleEn: 'Sauces (60 ml) — 3 SAR each',
      imageUrl: '',
      sortOrder: 5,
      visible: true,
      ownerUid,
    },
  ];
}

export function buildDefaultProducts(ownerUid = 'system'): MenuProduct[] {
  return [
    // 1. قيشا سيجنتشر (GEESHA'S SIGNATURE) — 30 SAR base (24 SAR with 20% Opening Special)
    {
      id: 'prod_signature',
      categoryId: 'cat_signature',
      nameAr: 'قيشا سيجنتشر',
      nameEn: "GEESHA'S SIGNATURE",
      descriptionAr:
        '700 مل + صحن من اختيارك. المشروب: كركدية / موهيتو إنرجي / آيس تي (خوخ أو باشن فروت) — الصحن: بان كيك / لحوح / بطاطس.',
      descriptionEn:
        '700 ml + Bowl. Drink: Hibiscus / Energy Mojito / Iced Tea (Peach or Passion Fruit) — Bowl: Pancake / Lahoh / Fries.',
      price: 30,
      largePrice: null,
      volumeMl: null,
      volumeApprox: false,
      imageUrl: IMG.signature,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 1,
      ownerUid,
    },

    // 2. مشروبات (Beverages — 500 ml) — 24 SAR each
    {
      id: 'prod_drink_hibiscus',
      categoryId: 'cat_drinks',
      nameAr: 'كركدية',
      nameEn: 'Hibiscus',
      descriptionAr: 'مشروب كركدية بارد ومنعش',
      descriptionEn: 'Chilled refreshing hibiscus drink',
      price: 24,
      largePrice: null,
      volumeMl: 500,
      volumeApprox: false,
      imageUrl: IMG.hibiscus,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: false,
      sortOrder: 1,
      ownerUid,
    },
    {
      id: 'prod_drink_ice_tea',
      categoryId: 'cat_drinks',
      nameAr: 'آيس تي',
      nameEn: 'Iced Tea',
      descriptionAr: 'شاي مثلج منعش بنكهة من اختيارك: خوخ أو باشن فروت',
      descriptionEn: 'Refreshing iced tea in your choice of flavor: Peach or Passion Fruit',
      price: 24,
      largePrice: null,
      volumeMl: 500,
      volumeApprox: false,
      imageUrl: IMG.icedTea,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 2,
      ownerUid,
    },
    {
      id: 'prod_drink_mojito',
      categoryId: 'cat_drinks',
      nameAr: 'موهيتو إنرجي',
      nameEn: 'Energy Mojito',
      descriptionAr: 'موهيتو بمشروب الطاقة والليمون والنعناع · يحتوي على الكافيين',
      descriptionEn: 'Energy drink mojito with lime & mint · contains caffeine',
      price: 24,
      largePrice: null,
      volumeMl: 500,
      volumeApprox: false,
      imageUrl: IMG.mojito,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: false,
      sortOrder: 3,
      ownerUid,
    },
    {
      id: 'prod_drink_karak',
      categoryId: 'cat_drinks',
      nameAr: 'شاي كرك',
      nameEn: 'Karak Tea',
      descriptionAr: 'شاي كرك عدني بالحليب وببهارات خاصة، يُحضّر طازجاً ويُقدّم ساخناً — 300 مل',
      descriptionEn:
        'Adeni karak tea with milk and special spices, freshly brewed and served hot — 300 ml',
      price: 5,
      largePrice: null,
      volumeMl: 300,
      volumeApprox: false,
      imageUrl: IMG.karak,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: false,
      sortOrder: 4,
      ownerUid,
    },

    // 3. مخبوزات وموالح (Baked Goods & Savories — Clear Portions)
    {
      id: 'prod_snack_lahoh',
      categoryId: 'cat_snacks',
      nameAr: 'لحوح',
      nameEn: 'Lahoh',
      descriptionAr: 'لحوح طازج متوفر بحجمين: صغير (~180 جم) بسعر 8 ريال · كبير (~250 جم) بسعر 12 ريال',
      descriptionEn: 'Fresh traditional lahoh in two sizes: Small (~180 g) 8 SAR · Large (~250 g) 12 SAR',
      price: 8,
      largePrice: 12,
      smallSizeLabel: '~180 جم',
      largeSizeLabel: '~250 جم',
      volumeMl: null,
      volumeApprox: false,
      imageUrl: IMG.lahoh,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 1,
      ownerUid,
    },
    {
      id: 'prod_snack_fries',
      categoryId: 'cat_snacks',
      nameAr: 'بطاطس',
      nameEn: 'Fries',
      descriptionAr: 'بطاطس مقرمشة متوفرة بحجمين: صغير (~150 جم) بسعر 8 ريال · كبير (~220 جم) بسعر 13 ريال',
      descriptionEn: 'Crispy seasoned fries in two sizes: Small (~150 g) 8 SAR · Large (~220 g) 13 SAR',
      price: 8,
      largePrice: 13,
      smallSizeLabel: '~150 جم',
      largeSizeLabel: '~220 جم',
      volumeMl: null,
      volumeApprox: false,
      imageUrl: IMG.fries,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 2,
      ownerUid,
    },
    {
      id: 'prod_snack_pancake',
      categoryId: 'cat_snacks',
      nameAr: 'بان كيك',
      nameEn: 'Pancake',
      descriptionAr: 'ميني بان كيك طازج متوفر بحجمين: صغير (8 قطع) بسعر 12 ريال · كبير (12 قطعة) بسعر 16 ريال',
      descriptionEn: 'Fresh mini pancakes in two sizes: Small (8 pcs) 12 SAR · Large (12 pcs) 16 SAR',
      price: 12,
      largePrice: 16,
      smallSizeLabel: '8 قطع',
      largeSizeLabel: '12 قطعة',
      volumeMl: null,
      volumeApprox: false,
      imageUrl: IMG.pancake,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 3,
      ownerUid,
    },

    // التشيز كيك (Cheesecake — 1 slice ~180 g) — 23 SAR under Bites / لقمتنا
    {
      id: 'prod_special_cheesecake',
      categoryId: 'cat_snacks',
      nameAr: 'التشيز كيك',
      nameEn: 'Cheesecake',
      descriptionAr: 'تشيز كيك كريمي طازج — قطعة (~180 جم)',
      descriptionEn: 'Basque cheesecake — 1 slice (~180 g)',
      price: 23,
      largePrice: null,
      smallSizeLabel: 'قطعة (~180 جم)',
      volumeMl: null,
      volumeApprox: false,
      imageUrl: IMG.cheesecake,
      isPlaceholderImage: false,
      available: true,
      visible: true,
      isApproved: true,
      needsNameReview: false,
      supportsModifiers: true,
      sortOrder: 4,
      ownerUid,
    },
  ];
}

export function buildDefaultModifiers(ownerUid = 'system'): MenuModifier[] {
  const snackAndSig = [
    'prod_signature',
    'prod_snack_lahoh',
    'prod_snack_fries',
    'prod_snack_pancake',
  ];
  const sweetItems = ['prod_signature', 'prod_snack_pancake', 'prod_special_cheesecake'];
  const savoryItems = ['prod_signature', 'prod_snack_lahoh', 'prod_snack_fries'];

  return [
    // Signature Cup — Drink choices (700 ml, included in 24 SAR)
    {
      id: 'mod_sig_cup_hibiscus',
      type: 'flavor',
      nameAr: 'كركدية',
      nameEn: 'Hibiscus',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 1,
      ownerUid,
    },
    {
      id: 'mod_sig_cup_mojito',
      type: 'flavor',
      nameAr: 'موهيتو إنرجي',
      nameEn: 'Energy Mojito',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 2,
      ownerUid,
    },
    {
      id: 'mod_sig_cup_iced_tea',
      type: 'flavor',
      nameAr: 'آيس تي خوخ',
      nameEn: 'Peach Iced Tea',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 3,
      ownerUid,
    },
    {
      id: 'mod_sig_cup_iced_tea_passion',
      type: 'flavor',
      nameAr: 'آيس تي باشن فروت',
      nameEn: 'Passion Fruit Iced Tea',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 4,
      ownerUid,
    },

    // Signature Cup — Bowl choices (500 ml, included in 24 SAR)
    {
      id: 'mod_sig_bowl_pancake',
      type: 'option',
      nameAr: 'بان كيك',
      nameEn: 'Pancake',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 5,
      ownerUid,
    },
    {
      id: 'mod_sig_bowl_lahoh',
      type: 'option',
      nameAr: 'لحوح',
      nameEn: 'Lahoh',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 6,
      ownerUid,
    },
    {
      id: 'mod_sig_bowl_fries',
      type: 'option',
      nameAr: 'بطاطس',
      nameEn: 'Fries',
      price: 0,
      productIds: ['prod_signature'],
      active: true,
      isApproved: true,
      sortOrder: 7,
      ownerUid,
    },

    // Iced Tea (500 ml) — Customer Flavor Choice (Peach / Passion Fruit)
    {
      id: 'mod_icetea_peach',
      type: 'flavor',
      nameAr: 'خوخ',
      nameEn: 'Peach',
      price: 0,
      productIds: ['prod_drink_ice_tea'],
      active: true,
      isApproved: true,
      sortOrder: 8,
      ownerUid,
    },
    {
      id: 'mod_icetea_passion_fruit',
      type: 'flavor',
      nameAr: 'باشن فروت',
      nameEn: 'Passion Fruit',
      price: 0,
      productIds: ['prod_drink_ice_tea'],
      active: true,
      isApproved: true,
      sortOrder: 9,
      ownerUid,
    },

    // 10 Official 60 ml Sauce Cups — 3 SAR each
    {
      id: 'mod_sauce_chocolate',
      type: 'topping',
      nameAr: 'صوص شوكولاتة',
      nameEn: 'Chocolate Sauce',
      price: 3,
      productIds: sweetItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_chocolate,
      active: true,
      isApproved: true,
      sortOrder: 10,
      ownerUid,
    },
    {
      id: 'mod_sauce_strawberry',
      type: 'topping',
      nameAr: 'صوص فراولة',
      nameEn: 'Strawberry Sauce',
      price: 3,
      productIds: sweetItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_strawberry,
      active: true,
      isApproved: true,
      sortOrder: 11,
      ownerUid,
    },
    {
      id: 'mod_sauce_cheese',
      type: 'topping',
      nameAr: 'صوص الجبن',
      nameEn: 'Cheese Sauce',
      price: 3,
      productIds: snackAndSig,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_cheese,
      active: true,
      isApproved: true,
      sortOrder: 12,
      ownerUid,
    },
    {
      id: 'mod_sauce_garlic',
      type: 'topping',
      nameAr: 'ثومية',
      nameEn: 'Garlic Sauce',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_garlic,
      active: true,
      isApproved: true,
      sortOrder: 13,
      ownerUid,
    },
    {
      id: 'mod_sauce_shatta',
      type: 'topping',
      nameAr: 'شطة',
      nameEn: 'Hot Sauce',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_shatta,
      active: true,
      isApproved: true,
      sortOrder: 14,
      ownerUid,
    },
    {
      id: 'mod_sauce_ketchup',
      type: 'topping',
      nameAr: 'كاتشب',
      nameEn: 'Ketchup',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_ketchup,
      active: true,
      isApproved: true,
      sortOrder: 15,
      ownerUid,
    },
    {
      id: 'mod_sauce_hilbah',
      type: 'topping',
      nameAr: 'حلبة',
      nameEn: 'Hilbah Sauce',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_hilbah,
      active: true,
      isApproved: true,
      sortOrder: 16,
      ownerUid,
    },
    {
      id: 'mod_sauce_humar',
      type: 'topping',
      nameAr: 'حُمر',
      nameEn: 'Humar (Tamarind)',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_humar,
      active: true,
      isApproved: true,
      sortOrder: 17,
      ownerUid,
    },
    {
      id: 'mod_sauce_spicy_chili',
      type: 'topping',
      nameAr: 'شطة حارة',
      nameEn: 'Spicy Hot Sauce',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_spicy_chili,
      active: true,
      isApproved: true,
      sortOrder: 18,
      ownerUid,
    },
    {
      id: 'mod_sauce_green_cilantro',
      type: 'topping',
      nameAr: 'الصوص الأخضر',
      nameEn: 'Green Sauce',
      price: 3,
      productIds: savoryItems,
      imageUrl: DEFAULT_SAUCE_IMAGES.mod_sauce_green_cilantro,
      active: true,
      isApproved: true,
      sortOrder: 19,
      ownerUid,
    },
  ];
}

export function buildDefaultPromoBoard() {
  return {
    enabled: true,
    showShowcaseBoard: false,
    tickerEnabled: true,
    tickerTextAr:
      'عرض الافتتاح | OPENING SPECIAL — خصم 20% على كامل المنيو · قيشا سيجنتشر 24 ر.س بدلاً من 30 ر.س · ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا',
    tickerTextEn:
      "عرض الافتتاح | OPENING SPECIAL — 20% OFF the entire menu · GEESHA'S SIGNATURE 24 SAR (was 30 SAR) · GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE",
    tickerSpeed: 'normal' as const,
    autoRotateSec: 6,
    launchDiscountEnabled: true,
    launchDiscountPercent: 20,
    keptPriceModeEnabled: false,
    keptSignaturePrice: 24,
    slides: [
      {
        id: 'promo_grand_opening',
        active: true,
        eyebrowAr: 'عرض الافتتاح | OPENING SPECIAL',
        eyebrowEn: 'عرض الافتتاح | OPENING SPECIAL',
        titleAr: 'خصم 20% بمناسبة الافتتاح على كامل المنيو',
        titleEn: '20% Off the Entire Menu for Our Grand Opening',
        subtitleAr:
          'قيشا سيجنتشر الآن 24 ر.س بدلاً من 30 ر.س مع خصم 20% على جميع المشروبات ولقمتنا والصلصات عند الطلب والاستلام من الشباك.',
        subtitleEn:
          "GEESHA'S SIGNATURE is now 24 SAR (was 30 SAR), plus 20% off all drinks, bites, and sauces for window pickup.",
        highlightAr: 'خصم 20%',
        highlightEn: '20% OFF',
        validUntilAr: 'عرض الافتتاح · استلام مباشر من الشباك',
        validUntilEn: 'Opening Special · Direct window pickup',
        ctaLabelAr: 'اطلب قيشا سيجنتشر الآن',
        ctaLabelEn: "Order GEESHA'S SIGNATURE",
        ctaTargetType: 'product' as const,
        ctaTargetId: 'prod_signature',
        imageUrl: IMG.signature,
        theme: 'obsidian' as const,
      },
      {
        id: 'promo_loyalty_launch',
        active: true,
        eyebrowAr: 'مكافأة عملائنا',
        eyebrowEn: 'Loyalty Reward',
        titleAr: 'ولاء قيشا سيجنتشر · اشترِ 5 واحصل على السادس مجانًا',
        titleEn: "GEESHA'S SIGNATURE Loyalty · Buy 5, Get the 6th FREE",
        subtitleAr:
          'سجّل برقم جوالك في نظام الولاء وتُحسب أختامك تلقائياً مع كل طلب مكتمل.',
        subtitleEn:
          "Join with your mobile number and earn automatic stamps on every completed GEESHA'S SIGNATURE order.",
        highlightAr: '5 + 1 مجانًا',
        highlightEn: '5 + 1 Free',
        validUntilAr: 'سارٍ على جميع نكهات قيشا سيجنتشر',
        validUntilEn: "Valid on all GEESHA'S SIGNATURE combinations",
        ctaLabelAr: 'استعرض قيشا سيجنتشر',
        ctaLabelEn: "Explore GEESHA'S SIGNATURE",
        ctaTargetType: 'category' as const,
        ctaTargetId: 'cat_signature',
        imageUrl: '',
        theme: 'amber' as const,
      },
    ],
  };
}

export function buildDefaultSettings(updatedBy = 'system'): MenuSettings {
  return {
    storeNameAr: 'قيشا بايتز',
    storeNameEn: "Geesha's Bite",
    currency: 'SAR',
    defaultToppingPrice: 3,
    publishedVersion: 1,
    hasUnpublishedChanges: false,
    updatedBy,
    contactPhone: '+966 56 510 1335',
    whatsappNumber: '+966 56 510 1335',
    locationAr: '',
    locationEn: '',
    mapsUrl: 'https://maps.app.goo.gl/4Utf2GVmrouBYrdw8?g_st=ac',
    workingHoursAr: 'يوميًا 4:30 عصرًا – 6:30 صباحًا',
    workingHoursEn: 'Daily 4:30 PM – 6:30 AM',
    instagramHandle: 'geesha_bite',
    tiktokHandle: 'geesha.bite',
    snapchatHandle: '',
    autoPrintThermalReceipt: true,
    promoBoard: buildDefaultPromoBoard(),
  };
}

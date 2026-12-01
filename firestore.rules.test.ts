/**
 * QISHA PIZZA — Firestore Security Rules Test Suite (Dirty Dozen Verification)
 * Verifies that all 12 adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: {
    uid: string;
    email: string;
    email_verified: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByPillar: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Product Injection',
    operation: 'create',
    path: '/published_products/hack_1',
    auth: null,
    payload: {
      id: 'hack_1',
      categoryId: 'cat_signature',
      nameAr: 'منتج مخترق',
      nameEn: 'Hacked Item',
      price: 1,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4 & Denial-of-Wallet Auth Gate',
  },
  {
    id: 2,
    name: 'Non-Admin Authenticated Write',
    operation: 'create',
    path: '/products/hack_2',
    auth: { uid: 'customer_1', email: 'customer@example.com', email_verified: true },
    payload: {
      id: 'hack_2',
      categoryId: 'cat_signature',
      nameAr: 'اختراق',
      nameEn: 'Hack',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4 Tiered Identity Logic (isAdmin)',
  },
  {
    id: 3,
    name: 'Unverified Email Spoof Attack',
    operation: 'create',
    path: '/categories/cat_spoof',
    auth: { uid: 'spoof_uid', email: 'AzozSindi23@gmail.com', email_verified: false },
    payload: {
      id: 'cat_spoof',
      nameAr: 'قسم مزيف',
      nameEn: 'Spoof Category',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Email Spoofing Test (email_verified == true)',
  },
  {
    id: 4,
    name: 'Self-Assigned Admin Privilege Escalation',
    operation: 'create',
    path: '/admins/customer_1',
    auth: { uid: 'customer_1', email: 'customer@example.com', email_verified: true },
    payload: {
      uid: 'customer_1',
      email: 'customer@example.com',
      displayName: 'Attacker',
      role: 'owner',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Prevent Self-Assigned Roles',
  },
  {
    id: 5,
    name: 'Shadow / Ghost Field Injection',
    operation: 'create',
    path: '/products/prod_shadow',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      id: 'prod_shadow',
      categoryId: 'cat_signature',
      nameAr: 'منتج',
      nameEn: 'Item',
      isFreeForever: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 Strict Keys (keys().hasOnly)',
  },
  {
    id: 6,
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    path: '/products/bad$id with spaces',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: { id: 'bad$id with spaces' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 3 Path Variable Hardening (isValidId)',
  },
  {
    id: 7,
    name: 'Orphaned Product Without Valid Category',
    operation: 'create',
    path: '/products/prod_orphan',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      id: 'prod_orphan',
      categoryId: 'non_existent_category',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 1 & 11 Global Consistency Invariant (exists)',
  },
  {
    id: 8,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/categories/cat_forged_time',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      id: 'cat_forged_time',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Temporal Integrity (createdAt == request.time)',
  },
  {
    id: 9,
    name: 'Immutable Field Tampering (ownerUid / createdAt)',
    operation: 'update',
    path: '/products/prod_signature',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      ownerUid: 'other_user',
      createdAt: '2026-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immortal Field Rule & affectedKeys().hasOnly()',
  },
  {
    id: 10,
    name: 'Value Poisoning on Whitelisted Key',
    operation: 'update',
    path: '/products/prod_signature',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      price: 'invalid-string-price',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 Validation Blueprint on Update',
  },
  {
    id: 11,
    name: 'Public Scrape of Unapproved / Hidden Products',
    operation: 'list',
    path: '/published_products',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 8 Secure List Queries (resource.data.isApproved == true)',
  },
  {
    id: 12,
    name: 'Oversized Array / String Denial-of-Wallet',
    operation: 'create',
    path: '/modifiers/mod_oversized',
    auth: { uid: 'admin_1', email: 'AzozSindi23@gmail.com', email_verified: true },
    payload: {
      id: 'mod_oversized',
      nameAr: 'x'.repeat(500),
      productIds: Array.from({ length: 45 }, (_, i) => `prod_${i}`),
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 5 Total Array Guarding & Size Bounds',
  },
];

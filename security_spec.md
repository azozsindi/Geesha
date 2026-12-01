# QISHA PIZZA — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Public Read Isolation**: Customers scanning the QR menu or viewing the Cashier Display never need authentication, yet they may ONLY read documents in `published_categories` (where `visible == true`), `published_products` (where `visible == true && isApproved == true`), `published_modifiers` (where `active == true && isApproved == true`), and `menu_settings/main`.
2. **Draft & Unapproved Containment**: Unapproved items (such as unconfirmed Bowl options) and unpublished draft edits in `categories`, `products`, and `modifiers` are strictly inaccessible to unauthenticated or non-admin users.
3. **Zero-Trust Admin Verification**: Write access to any collection requires `request.auth != null`, `request.auth.token.email_verified == true`, and verified admin identity (bootstrapped owner email or verified record in `/admins/{uid}`).
4. **Relational Integrity**: Every `Product` created in `/products/{productId}` MUST reference an existing category in `/categories/{categoryId}`. Every `Product` published to `/published_products/{productId}` MUST reference an existing category in `/published_categories/{categoryId}` (enforced via `exists()` or `existsAfter()` for atomic publish batches).
5. **Immutable Audit Fields & Server Timestamps**: `ownerUid`, `id`, and `createdAt` are immutable after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
6. **Strict Schema & Volumetric Bounds**: All strings enforce exact `.size()` bounds matching `firebase-blueprint.json`; `productIds` arrays are bounded (`size() <= 30`); shadow/extra fields are rejected via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Payload / Request Summary | Expected Result |
|---|---------------|-------------|---------------------------|-----------------|
| 1 | Unauthenticated Product Injection | `/published_products/hack_1` | Anonymous `create` with valid product fields | `PERMISSION_DENIED` |
| 2 | Non-Admin Authenticated Write | `/products/hack_2` | Signed-in customer (`uid: user_1`) attempting `create` | `PERMISSION_DENIED` |
| 3 | Unverified Email Spoof | `/categories/cat_spoof` | Token has admin email but `email_verified: false` | `PERMISSION_DENIED` |
| 4 | Self-Privilege Escalation | `/admins/user_1` | Signed-in non-admin trying to create own admin doc with `role: 'owner'` | `PERMISSION_DENIED` |
| 5 | Shadow / Ghost Field Injection | `/products/prod_shadow` | Admin `create` with extra field `isFreeForever: true` | `PERMISSION_DENIED` |
| 6 | Path ID Poisoning | `/products/../../bad id!!` | Admin `create` with invalid characters in document ID | `PERMISSION_DENIED` |
| 7 | Orphaned Product Write | `/products/prod_orphan` | Admin `create` referencing non-existent `categoryId: 'cat_missing'` | `PERMISSION_DENIED` |
| 8 | Client Timestamp Forgery | `/categories/cat_time` | Admin `create` with client timestamp instead of `request.time` | `PERMISSION_DENIED` |
| 9 | Immutable Field Tampering | `/products/prod_sig` | Admin `update` attempting to alter `createdAt` or `ownerUid` | `PERMISSION_DENIED` |
| 10 | Value / Type Poisoning | `/products/prod_sig` | Admin `update` setting `price: "free"` (string instead of number/null) | `PERMISSION_DENIED` |
| 11 | Unapproved Public Data Scrape | `/published_products` | Public `list` query without `where('isApproved', '==', true)` | `PERMISSION_DENIED` |
| 12 | Oversized Array / String DoW | `/modifiers/mod_big` | Admin `create` with `productIds` length > 30 or `nameAr` > 100 chars | `PERMISSION_DENIED` |

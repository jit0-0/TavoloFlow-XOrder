# OORDERING implementation and launch-readiness audit

## Purpose

This document is the working acceptance checklist for turning the existing TavoloFlow codebase into OORDERING, a restaurant ordering and operations platform intended for restaurants in Nepal.

A feature is not complete merely because a route, component, controller, service, or database table exists. It must pass relevant automated tests and an end-to-end test in a deployed-like environment.

## Status definitions

- **Not audited** — implementation and behavior have not yet been checked.
- **Implemented, unverified** — code appears to exist, but its complete user journey has not passed tests.
- **Needs changes** — a defect, missing requirement, security concern, or documentation gap has been found.
- **Verified** — automated tests and documented end-to-end acceptance checks pass.
- **Not in scope** — intentionally unsupported and clearly disclosed to customers.

No feature should be advertised as production-ready until it is marked Verified.

## Product identity and market configuration

| Area | Expected behavior | Current status |
|---|---|---|
| Product branding | OORDERING name, logo, metadata, emails, page titles and help content are consistent | Needs changes: repository documentation still uses TavoloFlow branding |
| Nepal defaults | NPR currency, Asia/Kathmandu time zone, Nepal phone/address handling and Nepali/English customer language support | Implemented, unverified |
| Restaurant onboarding | Verified owner signup, email confirmation, restaurant creation, safe retry and owner membership | Implemented, unverified |
| Tenant isolation | A restaurant's users and records cannot access another restaurant's data | Not audited |
| Deployment configuration | Required secrets are documented, validated and never exposed to browser bundles or logs | Not audited |

## Feature inventory and acceptance checks

### 1. Authentication and accounts

- Owner registration and email verification.
- Login, logout, session expiration and session revocation.
- Owner, staff and platform administrator authorization boundaries.
- Restaurant membership resolution and multi-restaurant selection where supported.
- Password reset/change and invitation acceptance.
- Rate limiting, CSRF protection and safe error responses.

**Acceptance:** test valid and invalid credentials, unverified email, expired session, revoked session, unauthorized role, and cross-restaurant access.

### 2. Restaurant setup and settings

- Restaurant profile, contact details, address, language, currency and time zone.
- Service activation and ordering availability controls.
- QR dine-in and online ordering configuration.
- Restaurant public link and delivery settings.
- Theme and customer-menu presentation settings.

**Acceptance:** save settings, reload the page, confirm persistence, and verify that disabled services cannot accept orders.

### 3. Menu management

- Categories and ordering.
- Dishes, descriptions, photos, prices and availability.
- Nepali and English content and fallback behavior.
- Allergen review and display.
- Shared option groups, required choices, extras and price adjustments.
- Sale prices and correct price snapshots on orders.

**Acceptance:** create, edit, reorder, disable and delete test menu data; verify customer and staff menus; verify server-side price calculations.

### 4. Tables and QR dine-in

- Create and manage tables.
- Generate stable QR codes.
- Open and close visits.
- Guest join-code or configured code-free access.
- Guest session boundaries and closed-visit invalidation.

**Acceptance:** scan a QR code, join the correct active visit, place an order, close the visit, and confirm the old guest access no longer works.

### 5. Customer ordering

- Browse menu without an account.
- Cart, required options, quantity and notes.
- Server-side validation of item availability and prices.
- Duplicate-submission protection.
- Order confirmation and order status.

**Acceptance:** test valid order, unavailable item, invalid option, changed price, duplicate request and network retry.

### 6. Floor and restaurant operations

- Table/visit overview.
- Staff-created orders where supported.
- Table service state and ordering pause controls.
- Bill and visit history.

**Acceptance:** verify that staff can perform permitted operations and cannot perform owner-only actions.

### 7. Kitchen and pass

- Incoming order visibility.
- Order and dish status transitions.
- Category filters and kitchen workflow.
- Served/handed-over behavior where supported.
- Refresh and recovery after temporary network interruption.

**Acceptance:** place an order as a guest, process it in the kitchen, mark it served, and confirm the customer/staff views remain consistent.

### 8. Online pickup and delivery

- Public restaurant ordering link.
- Immediate and scheduled pickup where enabled.
- Delivery address, delivery range and fee calculation.
- Delivery fee confirmation and minimum-order rules.
- Staff acceptance/rejection and preparation estimates.
- Customer order tracking.

**Acceptance:** test pickup and delivery, out-of-range address, closed hours, scheduled order, fee boundaries and rejected order.

### 9. Billing and payments

- Bill totals and price snapshots.
- Discounts/coupons where enabled.
- Recording cash and other supported offline payment methods.
- Payment reconciliation and duplicate protection.
- Optional online payment and webhook processing, if enabled.
- Refund and settlement behavior where supported.

**Acceptance:** verify totals independently, prevent double payment, test payment failure and webhook retries, and reconcile the final bill.

### 10. Team and permissions

- Staff invitations and acceptance.
- Role assignment and access changes.
- Revocation and inactive membership handling.
- Restaurant-scoped permissions.

**Acceptance:** test each role against every protected operation and verify access is revoked after membership changes.

### 11. Inventory and purchasing

- Ingredients, suppliers and recipes.
- Purchase orders and receiving.
- Stock movements and stocktake.
- Order-driven inventory consumption where configured.

**Acceptance:** verify quantity and cost calculations, duplicate receiving prevention, and restaurant isolation. Clearly disclose any inventory functions that are not ready for customer use.

### 12. Subscriptions and platform administration

- Restaurant subscription status and notices.
- Trial behavior and expiry.
- Plan and payment configuration.
- Platform administrator restaurant/account management.
- Administrative auditability and protected access.

**Acceptance:** verify trial creation and expiry, subscription state changes, billing permissions and platform-versus-restaurant access boundaries.

### 13. Notifications and integrations

- Browser push notifications where configured.
- Delivery routing provider configuration.
- Online payment provider configuration.
- Anti-bot verification and rate limits.
- Safe behavior when optional integrations are unavailable.

**Acceptance:** test configured, unconfigured, invalid-key, timeout and provider-failure scenarios.

## Engineering verification gates

Before release, all of the following must pass:

1. Backend formatting and .NET build.
2. EF Core pending-model-change check.
3. Backend integration tests against disposable PostgreSQL.
4. Frontend formatting, lint, logic tests and production build.
5. Playwright end-to-end tests.
6. Database migration review and staging application.
7. Security review of RLS, grants, SECURITY DEFINER functions, cookies, CSRF, secrets and tenant boundaries.
8. Manual tests on desktop and common Android phone screen sizes.
9. Backup and restore test.
10. Production deployment smoke test and rollback procedure.

## Known release blockers

- The current repository still contains TavoloFlow/Qiao TavoloFlow branding and documentation that must be reconciled with OORDERING.
- The database connection secret in Codespaces must be confirmed to contain the complete connection string with the intended Search Path set to oordering_app.
- The oordering_app EF schema has not yet been populated by the application's migrations.
- The database migration history and older Supabase migration files need reconciliation before any migration is applied.
- GitHub Actions has not yet reported a successful CI run for the database-isolation PR.
- The live registration, ordering, payment and restaurant-operations journeys have not yet been proven end-to-end in a production-like deployment.

## Release rule

Do not use “market-ready”, “fully working” or “production-ready” in customer-facing claims until the engineering gates and relevant feature acceptance checks pass. Features that are intentionally unavailable must be clearly marked as unavailable rather than presented as working.

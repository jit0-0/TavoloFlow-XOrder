# OORDERING implementation roadmap (Stages 5–10)

This is the implementation contract for the OORDERING adoption branch. It deliberately preserves TavoloFlow's operational application while replacing the customer-facing product identity and the restaurant-account identity provider.

## Stage 5 — Brand replacement

First pass committed:
- Shared product constant: `OORDERING`
- Shared brand component uses the circular orange O mark
- SVG wordmark and favicon
- Browser title and staff/platform web manifests
- Brand guide at `docs/OORDERING_BRAND.md`

Still required before calling Stage 5 complete:
- Replace old raster PWA icon files with generated OORDERING icon assets (192, 512 and maskable 512)
- Audit every visible screen, email/template, push notification, install prompt and metadata string
- Keep upstream copyright/license notices; do not remove legally required attribution
- Keep each restaurant's own logo/name on its customer menu

## Stage 6 — Supabase authentication

The frontend should use Supabase Auth email/password sessions and send the access token as a Bearer token to the OORDERING API.

The API must validate JWT signature, issuer, audience and expiry using the project's supported signing-key/JWKS configuration. It must not trust user-editable metadata or client-supplied restaurant IDs/roles.

For each store request the backend must:
1. Read the verified Supabase subject (JWT `sub`).
2. Resolve an active `public.restaurant_memberships` row.
3. Resolve `tavoloflow.xorder_restaurant_links` and `tavoloflow.xorder_user_links`.
4. Load the linked TavoloFlow `RestaurantUser` and `Restaurant` records and populate the existing `CurrentAccount` request context.
5. Reject missing, suspended, ambiguous or incomplete mappings.

Keep the existing guest and platform authentication schemes separate. Keep old store-cookie login as a temporary migration fallback until end-to-end tests pass. Do not map the kitchen role to generic STAFF without auditing every authorization policy. Manager/staff/kitchen must have explicitly reviewed permissions.

## Stage 7 — Restaurant onboarding

Registration must create the restaurant, owner membership, TavoloFlow restaurant/user records and both identity bridge rows as one reliable provisioning workflow. Use a server-side transaction/outbox or an idempotent provisioning service so retries cannot create duplicate restaurants.

- Require verified owner email before enabling the owner workspace.
- Generate and validate a unique restaurant slug.
- Default Nepal settings to country `NP`, currency `NPR`, timezone `Asia/Kathmandu`.
- Never accept owner ID, role or membership status from browser input.
- Support multiple restaurant memberships with an explicit server-validated restaurant selection.
- Add staff invitations through the existing membership/invite model, with role-specific access.

## Stage 8 — Customer QR ordering

Preserve the existing TavoloFlow guest experience and test the whole chain:
1. Owner creates tables in the restaurant workspace.
2. API generates a unique, unguessable table/visit QR entry per table.
3. Customer scans the QR and opens the correct restaurant's published menu and table context.
4. Customer can browse, choose options, set quantities and add notes without creating an account.
5. API recalculates prices from server-side menu data; never trust submitted totals.
6. Order is created idempotently and appears in the kitchen and staff workspaces.
7. Kitchen/staff can move the order through permitted status transitions.
8. Customer can view only the order/visit linked to their unguessable guest token.

Do not expose staff endpoints or private restaurant data through guest routes. QR codes must not encode staff credentials or database secrets.

## Stage 9 — Subscription system

The connected Supabase project already contains:
- `public.subscription_plans`
- `public.restaurant_subscriptions`
- `public.billing_events`

The three existing plans are Starter, Professional and Business. Their monthly/yearly prices are currently unset. There are currently no restaurant subscription rows. Do not create duplicate subscription tables.

Trial policy: start a 14-day trial automatically when a new restaurant is provisioned. Store the trial end on the subscription row. Make provisioning idempotent so re-running it cannot restart or extend a trial.

Before public pricing is enabled:
- Agree actual NPR plan prices and entitlements.
- Define grace-period behaviour and what becomes read-only after expiry.
- Keep published customer menus and existing order/bill records accessible during expiry; do not strand diners.
- Add a secure payment verification workflow. Manual bank/wallet payment can be the first option; activate paid status only after server-side verification.
- Treat provider callbacks as signed, idempotent events and record them in `billing_events`.
- Enforce entitlements in the API, not only by hiding UI buttons.

## Stage 10 — Final integration and release gates

Required automated/manual test coverage:
- Owner signup, email verification, login, logout, token refresh and revoked/suspended membership
- Cross-restaurant access denial and multi-restaurant selection
- Owner/manager/staff/kitchen permissions
- Staff invitation and acceptance
- 14-day trial creation exactly once; trial expiry and grace period
- Plan change, manual payment approval, duplicate payment event and failed payment
- QR scan, menu, modifiers, quantity, submit, duplicate submit, kitchen queue, status changes and bill
- Anonymous customer cannot access another table's order or staff APIs
- Restaurant-specific logo/menu remains visible, OORDERING platform branding remains consistent
- Database migration replay, backup/restore, frontend build and .NET tests

## Current verification status

- OORDERING first-pass brand files are committed on `xorder/supabase-auth`.
- Supabase project schema was inspected. Subscription tables and plan rows already exist; plan prices and subscriptions are currently empty.
- The identity bridge tables exist but have no mappings yet.
- No Supabase auth integration, onboarding, subscription provisioning, or end-to-end QR test is claimed complete.
- No frontend or .NET build has yet been run in this environment.

Do not deploy or replace the production login path until the API bearer validation, tenant mapping, permission tests and builds pass.

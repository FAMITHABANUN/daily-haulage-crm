# Changelog

## Vehicle catalog and billing desk integration
- One vehicle catalog of 45 types in 9 groups (DH-01..DH-10 plus market vehicles), used by client requests, partner vehicles, CRM leads and billing (`docs/VEHICLE_CATALOG.md`). Older categories are hidden, not deleted; admin can move requests and vehicles to catalog types.
- Billing desk now includes your desk's tools: rate calculator (50 km minimum, round trip, extras, standard services), rate card, customer rate sheets, partner rental rates, proforma, advance and part payments. Everything is saved and numbered.
- Margin (vehicle owner's rate) is staff-only, stored separately, never printed or sent to clients.
- Fixed: buttons inside forms (Add line, Cancel, delete) could submit the form; `btn()` now always uses `type="button"`.
- Fixed: GST rounding so CGST + SGST always equal the GST total; invoice numbers within the 16-character GST limit.
- Migration `0003_vehicle_catalog_and_rates.sql` (run after 0002).

## Roles, team pages and billing desk
**Roles:** removed `employee`; added `manager`, `team_lead`, `tele_caller` (intern kept). Reporting lines (`reports_to`) decide what a team lead sees.
**New pages:** `manager.html`, `teamlead.html`, `telecaller.html`, `billing.html` (see `docs/PAGE_MAP.md`).
**Billing:** numbered GST quotations and invoices, CGST/SGST vs IGST, payment records, receivables ageing, client GST details, company settings, printable documents (see `docs/BILLING_AUDIT.md`).
**Security:** CRM policies scoped by role; the staff directory no longer exposes names to clients and partners; pages redirect wrong-role users to their own dashboard instead of signing them out; login no longer breaks if the database is not yet migrated.
**Fixed:** `today()` in the CRM page also used UTC; admin quotes now go through the Billing desk.
**Migration:** `supabase/migrations/0002_roles_and_billing.sql` (run after 0001; deploy the updated `manage-user` function).

## 2026-12-17 - Review fixes
**Fixed**
- Live refresh no longer wipes forms being typed in or files already chosen; concurrent refreshes are coalesced instead of dropped; realtime is debounced.
- Admin "Track" now shows the live-map panel.
- `today()` uses the local date (was UTC, wrong in India before 5:30 AM).
- GPS points are only loaded for trips in transit (capped), not the whole history.
- Admin billing total uses the server total, matching the client view.
- Editing a client/partner in Team no longer silently resets their role to intern; staff dropdowns no longer list clients/partners.
- CSV export neutralises spreadsheet formulas.
- `const open` no longer shadows `window.open`.

**Added**
- Admin can open vehicle documents, payment proofs and delivery PODs; partners can open their own documents.
- Admin: send a revised quote or close a request after rejection; create and settle monthly rental records.
- Admin overview counts clients/partners from real accounts.
- Admin link in the CRM sidebar; `ops` users are routed to the admin dashboard.
- `manage-user` can create ops, client and partner accounts (with company).
- Partner GPS keeps the screen awake; clearer message if delivery proof linking fails.
- Real logo (cropped) in all headers and a proper favicon; focus outlines; aria-expanded on the menu; table header scope.
- supabase-js is self-hosted (`assets/vendor/`), no CDN dependency.
- CSP, HSTS and Permissions-Policy headers.
- `supabase/migrations/0001_portal_alignment.sql`, `supabase/export_live_schema.sql`, updated README.

**Still required (needs your live database)**
- Commit the live schema as `0000_baseline.sql` and audit RLS/RPC checks.
- Run migration 0001 after confirming its assumptions (status names, column names).

# Wholesale and Distributor Frontend Integration Report

## Status

Frontend implementation is blocked on the wholesale backend contract. No wholesale signup options, routes, or API calls have been added, so existing retailer, medical, and pharmacy behavior remains unchanged.

The backend checkout could not be inspected locally in this pass. The public `prod/Smartshop` branch was inspected read-only and currently supports only `RETAIL`, `MEDICAL`, and `PHARMACY` store types. `POST /api/auth/signup` provisions root tenants with those values; unsupported values are rejected. `GET /api/tenant/store-profile` currently returns only `storeType` and `pharmacyInventoryEnabled`. No wholesale/distributor endpoints or profile capabilities were found.

## Frontend integration rules

1. Do not expose wholesaler/distributor signup choices until the backend accepts and persists those account types. Sending them to the current signup endpoint would make registration fail.
2. Keep the existing retail signup payload and screens unchanged.
3. Enable wholesale navigation only from an authenticated, server-provided tenant capability. Do not infer eligibility from signup form values, local storage, URL parameters, or user-editable settings.
4. Keep wholesale procurement and B2B sales screens in a separate module. Do not alter the existing retailer POS flow for accounts without the wholesale capability.
5. Continue using authenticated API clients and server-derived tenant scope; the frontend must never provide a tenant ID to select wholesale data.

## Backend contract needed before frontend implementation

The backend must confirm the tenant classification model and provide:

- Root signup support for the selected wholesaler/distributor account type; child users must inherit the existing tenant type and must not be able to change it.
- An authenticated store-profile response with explicit wholesale capability fields. Missing or false fields must mean disabled.
- Tenant-scoped, paginated supplier and B2B customer APIs.
- Purchase-order and stock-receipt APIs with server-side validation, idempotency on stock-changing retries, and atomic inventory/movement updates.
- Wholesale sales-order, fulfillment, invoice, payment, and return APIs that define the authoritative pricing, tax, credit, and stock behavior.
- Role checks, tenant isolation, and migration/backfill behavior for existing `RETAIL`, `MEDICAL`, and `PHARMACY` tenants.

The route names, request/response fields, and whether `WHOLESALER`/`DISTRIBUTOR` are store types or a separate account category remain backend design decisions; the frontend must not guess these contracts.

## Planned frontend surfaces after the contract is available

- Signup: separate retailer, wholesaler, and distributor choices only after signup support is deployed.
- Wholesale workspace: supplier directory, purchase orders, receiving, and inventory history.
- B2B sales: customer directory, order entry, fulfillment, invoice, payment status, and returns.
- Wholesale billing: a dedicated workflow that consumes backend-calculated totals and stock allocations; existing retailer billing remains unchanged.
- Reports: supplier balances, purchase history, wholesale sales, outstanding B2B balances, and stock movement, using bounded server-side pagination and filters.

## Security, reliability, and rollout

- Use server-authoritative capability checks and API authorization; frontend gating is only a UX boundary.
- Require idempotency for retried stock-changing receipt/sale operations and render server errors without success-shaped fallbacks.
- Keep inventory changes and movement/audit records transactional on the backend; the frontend must refresh from authoritative responses.
- Use paginated queries and explicit date/search filters rather than downloading full tenant histories.
- Clear tenant-specific query state on logout and account/store changes; do not persist sensitive customer or invoice data in browser storage.
- Deploy backend schema/API support before enabling signup choices or wholesale navigation. Validate retailer regression separately from wholesale flows.

## Next step

Obtain the backend implementation/API contract and migration plan, then implement the frontend module against those confirmed endpoints. Until then, the safe frontend behavior is to leave wholesale signup and navigation unavailable.

# Backend Agent Instructions: Fix Products Missing from Billing

## Objective

Diagnose and fix cases where a product is visible in Inventory but absent from the Billing product list. Keep existing product, inventory, billing, pharmacy, tenant-isolation, and pagination behavior compatible.

The frontend source shows two contributing risks:

1. Inventory loads `GET /api/products` one page at a time (10 products per page) and uses those pages to display the inventory catalog.
2. Billing initially requests only page 0, size 100, from `GET /api/billing/products`. It does not request later pages. For non-pharmacy billing, it tries `/api/products?size=100` and then `/api/products` only when the previous endpoint returns a non-success HTTP status. A successful response with an empty list or an unrecognized envelope stops fallback.

Relevant frontend references:

- `src/Inventory/Inventory.jsx`: inventory paging, product list response normalization, and request scope.
- `src/Billing/BillingPage.jsx`: Billing endpoint selection, response normalization, and product filtering.
- `src/Config/api.js`: endpoint URLs and query parameters.
- `GST_BILLING_CONSOLIDATED_REFERENCE.md`: current documented paged product-catalog contract.

Do not assume the backend is the only cause: products beyond the first 100 also require a frontend pagination change. Coordinate that work with the frontend owner; do not make an unbounded response the backend workaround.

## Investigation before changes

1. Reproduce with the same authenticated user/store and record:
   - The product ID and the inventory page on which it appears.
   - The HTTP status, response body, and pagination metadata for:
     - `GET /api/products?page=0&size=10`
     - `GET /api/billing/products?page=0&size=100`
   - Relevant `X-Tenant-Id`, `X-Shop-Id`, `X-Organization-Id`, and authenticated-user context as seen by the backend. Do not log tokens or other secrets.
2. Trace both routes through controller, authorization/scope resolution, service, repository query, and DTO/serializer. Verify they use the intended authenticated tenant/store rather than silently choosing a global or default catalog.
3. Check whether the missing product is:
   - On a later page (Inventory has multiple pages; Billing currently requests page 0 only).
   - Omitted by the billing-specific query or an active/deleted/stock eligibility predicate.
   - Returned by the billing endpoint in a response shape Billing does not parse.
   - Stored under a different tenant/store scope or stale/duplicate product ID.
4. Compare endpoint results by product ID, not only product name. Preserve deliberate domain differences, such as pharmacy batch eligibility, unless the product owner confirms a behavior change.

## Required backend behavior

### Catalog scope and membership

- Ensure `/api/products` and `/api/billing/products` resolve the same authenticated store/tenant context according to the existing authorization model.
- Make `/api/billing/products` include every product that is valid for billing under the established business rules. Do not silently drop products because a display field, HSN, barcode, or sales statistic is absent.
- Preserve existing filtering for deleted, disabled, or otherwise non-billable products. Do not broaden cross-tenant visibility or remove authorization checks to make the lists match.
- Do not trust a client-supplied tenant ID over authenticated server-side scope. The Inventory frontend currently omits `X-Tenant-Id` on its `/api/products` request; inspect and preserve the established server scope resolution rather than copying that omission into Billing or bypassing tenant checks.
- If the endpoints intentionally differ, document the reason and return a clear, actionable error for scope/configuration failures instead of a successful but misleading empty catalog.

### Pagination and response compatibility

- Keep pagination bounded and preserve existing page and size query parameters.
- Return stable, deterministic ordering and accurate `number`, `size`, `totalElements`, and `totalPages` metadata. Page numbering should remain zero-based, as the frontend requests `page=0`.
- Keep the existing response contract compatible: a top-level `content` array with standard page metadata is preferred. The current Billing parser also accepts `page.content` or a raw array, but does **not** unwrap an extra `{ "data": { ... } }` envelope. Do not introduce a new nested envelope without coordinating a frontend update.
- A valid empty result must mean there are genuinely no matching, authorized, billable products; it must not mask a failed query, invalid scope, or serialization error.
- Do not ignore `size`, return the entire unbounded product table, or change defaults/maxima in a way that risks large responses. Billing currently requests only the first 100 items; backend pagination correctness alone will not make items on later pages appear in the current frontend.

### Product fields

Preserve the fields existing Billing and Inventory clients rely on, including product ID, name, selling price, quantity/stock, SKU/barcode where present, MRP, HSN/GST data, category, and configured units. Preserve current aliases/DTO compatibility; do not rename fields as part of this fix.

## Frontend coordination required

For catalogs that can exceed 100 billable products, coordinate a frontend change so Billing either:

- Fetches all bounded pages until `totalPages` is reached; or
- Uses a bounded, server-side search endpoint and clearly communicates when the initial catalog is incomplete.

Do not claim the >100-product case is fixed solely because the backend returns correct page 0 data. Keep the existing Billing search behavior and barcode lookup working, and ensure the frontend handles the canonical envelope. The backend change should remain independently backward compatible for current `/api/products` consumers.

## Regression tests

Add or update backend tests to cover:

1. Both endpoints return the same expected product IDs for the same authorized store, subject only to documented billing eligibility rules.
2. Products from another tenant/store are not returned, including when tenant headers are missing or conflicting.
3. A product omitted from one endpoint due to a predicate/DTO mapping is covered by a regression test.
4. Pagination returns a stable page boundary and accurate metadata for more than 100 products; the next page contains the remaining products without duplicates or omissions.
5. The response remains readable by existing clients: top-level `content`, standard pagination metadata, existing product field names, and a valid empty result.
6. Invalid/unauthorized scope and repository failures do not return a success-shaped empty catalog.
7. Pharmacy-specific product and stock rules remain unchanged.

## Acceptance criteria

- Reproducing with the affected product ID establishes exactly which backend route/query/scope caused the discrepancy, or establishes that the product is on a later page and requires the coordinated frontend pagination work.
- Authorized Inventory and Billing requests return the expected product ID under the documented eligibility rules.
- Cross-tenant isolation, invoice creation, product administration, inventory listing, pharmacy workflows, and paginated clients pass regression tests.
- No endpoint returns an unbounded product collection to work around the Billing client's current first-page-only behavior.
- Report the routes, response envelopes, relevant query/scope difference, backend changes, tests run, and any frontend follow-up still required.

# Pharmacy Inventory Frontend Integration

This report documents the frontend integration against the supplied Pharmacy Inventory Backend and Frontend Integration Report. The frontend does not implement, infer, or replace backend inventory rules.

## Tenant activation and isolation

- On authenticated startup, login, and account change, the app requests `GET /api/tenant/store-profile`.
- Pharmacy inventory is enabled only when the authenticated response contains `pharmacyInventoryEnabled: true`. Browser `shopType`, local storage, and signup values are not used to activate the module.
- Inventory and billing wait for the feature check before mounting. A failed or invalid response fails closed to existing retail behavior and is logged.
- Logout and account changes clear the in-memory feature flag. Pharmacy batches, alerts, and movements are held only in the pharmacy module's component state; they are not persisted in browser storage.
- Signup retains the existing `shopType` field and additionally sends canonical `storeType: "PHARMACY"` for pharma stores and `storeType: "MEDICAL"` for medical stores. Retail signup omits `storeType` and keeps the existing default behavior.
- Backend authorization and tenant resolution remain authoritative. UI role checks improve usability but are not a security boundary.

## Pharmacy inventory workflows

The pharmacy module is separate from the existing retail inventory screen and includes:

- Alert cards from the server for low-stock products, expired batches, expiring batches, and the configured expiry window.
- A paged batch register with product ID, expiry-before, and include-empty filters. The UI requests no more than 50 records per page (the backend limit is 100).
- Explicit status separation: migrated legacy batches are shown as held until verified; only `saleable === true` is described as saleable; expired or otherwise held batches are not presented as eligible stock.
- Legacy batch verification with operator-confirmed batch number, expiry, and physical quantity.
- Product creation through the existing `POST /api/products` API with `quantity: 0`; stock is added only through a batch receipt.
- Stock receipts with a secure `Idempotency-Key` request header. The key is not included in the JSON body or reused for a different operation.
- Irreversible batch write-offs with a required reason, quantity validation, and confirmation prompt.
- Paged, filterable movement history with server-sourced date, product, batch, movement, quantity, balance, and reason/reference information.
- Explicit loading, empty, retry, validation, authorization, and API error states. Filters are applied on demand to avoid unnecessary requests.

### Pharmacy endpoint contract used

| Method | Path | Frontend use |
|---|---|---|
| GET | `/api/tenant/store-profile` | Authenticated pharmacy feature flag |
| POST | `/api/pharmacy/inventory/receipts` | Add a product batch |
| POST | `/api/pharmacy/inventory/batches/{id}/verify` | Verify migrated legacy stock |
| GET | `/api/pharmacy/inventory/batches?page=&size=&productId=&expiryBefore=&includeEmpty=` | Paged batch register |
| GET | `/api/pharmacy/inventory/alerts?expiryWindowDays=90` | Alert counts |
| GET | `/api/pharmacy/inventory/movements?productId=&from=&to=&page=&size=` | Paged stock ledger |
| POST | `/api/pharmacy/inventory/batches/{id}/write-off` | Reasoned batch write-off |

Receipt JSON fields: `productId`, `batchNumber`, `expiryDate`, `quantity`, optional `purchasePrice`, and optional `supplierReference`. The idempotency key is sent only in the header.

Legacy verification JSON fields: `batchNumber`, `expiryDate`, and physically verified `quantity`. Write-off JSON fields: `quantity` and required `reason`.

Batch rows use `batchNumber`, `expiryDate`, `availableQuantity`, `saleable`, and `legacyBatch`; product details may be provided by the backend. Alert values use `lowStockProductCount`, `expiredBatchCount`, `expiringBatchCount`, and `expiryWindowDays`. The frontend does not calculate saleable quantity or allocate batches.

## Billing and invoice behavior

- Pharmacy billing continues to use the existing GST and non-GST invoice endpoints and existing product catalog API.
- Pharmacy invoice requests do not send `inventoryTrackingMode`, `batchAllocationPolicy`, tenant IDs, or client-calculated batch allocations.
- Product aggregate quantity is not used to block pharmacy checkout or cap cart quantity. The backend decides whether eligible, verified, unexpired batches can satisfy the invoice and returns the authoritative error when they cannot.
- Backend FEFO allocation, concurrency control, transactionality, aggregate product quantity updates, movement recording, returns, and cancellations remain backend responsibilities.
- The frontend reads the response's exact `pharmacyBatchAllocations` field, including allocation batch number, expiry, and sold quantity, for generated invoice previews/PDFs and invoice details when that field is present. Retail invoice output is unchanged.
- Returning to billing reloads the catalog from the existing product API. No frontend-only stock decrement or cancellation compensation is performed.

Expected allocation response data includes product identity and allocated batch/expiry/sold quantity in `pharmacyBatchAllocations`. The backend should include it in invoice creation responses and invoice detail responses. Legacy invoice responses without allocations continue to render without batch details.

## Database, security, and go-live responsibilities

- Database changes and the V44 Flyway migration are backend-owned; this frontend repository makes no DDL changes.
- The backend must keep receipt, verification, write-off, invoice allocation, return/cancellation, product aggregate, and movement ledger state transactionally consistent.
- Resolve tenant scope from the authenticated server context; never trust a tenant/store ID from the browser.
- Enforce role permissions, request validation, idempotency, append-only movement history, expiry/saleability checks, and concurrency-safe stock allocation on the server.
- Ensure migrated `LEGACY-*` stock remains held until verified and cannot be billed before verification.
- Deploy and validate the feature-flag profile response and all pharmacy endpoints before enabling the module for a production tenant.
- Confirm non-pharmacy tenants still receive the existing retail UI and retail billing payloads.

## Scope and responsive behavior

Prescription capture/validation, controlled-drug registers, product recall workflows, and regulatory reporting are not included. The UI is responsive across desktop, laptop, tablet, and mobile layouts; tables become stacked rows on narrow screens.

The frontend integration is not evidence that the backend endpoints, authorization rules, or database migration have been deployed.

# Backend Implementation Instruction: Remaining Pharmacy Frontend Flows

## Objective

Implement or verify the backend APIs required by the existing pharmacy frontend for the remaining recall, inter-store transfer, bank reconciliation, expiry-action update, and replenishment flows.

The frontend is in `uddhavdawale/ibfrontend`. It uses:

- `/api/pharmacy/inventory`
- `/api/pharmacy/procurement`
- The authenticated tenant context
- Existing `apiFetch` authentication and tenant scoping

Do not add tenant IDs to requests or allow a user to select another tenant.

## Tenant, Store, and Role Rules

- Apply these flows only to `MEDICAL` and `PHARMACY` tenants.
- Resolve the tenant from the authenticated session.
- Tenant inventory reads require an active authenticated tenant user.
- Inventory mutations require `store_admin`, `store_manager`, or `inventory_manager`.
- Procurement writes require `store_admin`, `store_manager`, or `inventory_manager`.
- Procurement reads require an authenticated active tenant user.
- Cross-tenant IDs, inactive tenants, unauthorized stores, and missing resources must return `403`, `404`, or `409` as appropriate.
- Preserve the existing error behavior:
  - `400`: field or business validation
  - `401`: not authenticated
  - `403`: role or store denial
  - `404`: missing or unavailable resource
  - `409`: conflict, stale state, duplicate key/payload, or stock inconsistency

## 1. Expiry Action API Completion

The frontend already loads expiry action candidates and the action queue. The backend must support all operations in the handoff.

### Required endpoints

```text
GET  /api/pharmacy/inventory/expiry-actions/candidates?withinDays=90&page=0&size=50
GET  /api/pharmacy/inventory/expiry-actions?status=&assignedUserId=&dueFrom=&dueTo=&page=0&size=50
GET  /api/pharmacy/inventory/expiry-actions/reminders?withinDays=7&page=0&size=50
GET  /api/pharmacy/inventory/expiry-actions/{id}
POST /api/pharmacy/inventory/expiry-actions
PUT  /api/pharmacy/inventory/expiry-actions/{id}
```

### Create contract

```json
{
  "batchId": 72,
  "assignedUserId": 9,
  "dueDate": "2027-01-15",
  "note": "Check return eligibility and separate from shelf stock"
}
```

Rules:

- `batchId` must be a positive saleable batch in the current tenant.
- The batch must be in-date and have positive stock.
- Due date must be today or later and not later than the batch expiry.
- Optional assignee must be active and belong to the same tenant.
- Assignee must have `inventory_manager`, `store_manager`, or `store_admin`.
- A batch may have only one `OPEN` or `IN_PROGRESS` action.
- Duplicate active actions return `409`.
- Keep notes operational and non-clinical.
- `assignedUserId` must not require or accept a tenant ID.

### Update contract

The frontend must send the current action version:

```json
{
  "status": "IN_PROGRESS",
  "assignedUserId": 9,
  "dueDate": "2027-01-15",
  "note": "Updated operational note",
  "expectedVersion": 3
}
```

Rules:

- Status values are `OPEN`, `IN_PROGRESS`, `REVIEWED`, and `CANCELLED`.
- `expectedVersion` is required.
- A stale version returns `409`; reload the action before retrying.
- `REVIEWED` and `CANCELLED` are terminal.
- Terminal actions must not be changed back to active states.
- Updates must return the batch, assignee, note, due date, status, audit user IDs/timestamps, and new version.

### List contracts

- `withinDays` for candidates is `1` through `365`.
- Candidate rows must include batch/product IDs, batch number, expiry date, days until expiry, and available quantity.
- Candidates must contain positive, saleable stock with expiry today through the requested window.
- Queue filters are `status`, `assignedUserId`, `dueFrom`, and `dueTo`.
- Page size is capped at `100`.
- Reminder `withinDays` is `0` through `30`.
- Reminders include open/in-progress actions due now or within the requested window, including overdue actions.

## 2. Product Recall Holds

### Required endpoints

```text
GET  /api/pharmacy/inventory/recalls?page=0&size=50
GET  /api/pharmacy/inventory/recalls/{id}
POST /api/pharmacy/inventory/recalls
POST /api/pharmacy/inventory/recalls/{id}/batches/{recallBatchId}/release
```

### Create contract

```json
{
  "productId": 842,
  "reference": "MANUFACTURER-RECALL-2026-01",
  "reason": "Supplier recall notice",
  "batchIds": [133, 134]
}
```

Rules:

- Require `Idempotency-Key`.
- The request must contain one tenant product and selected batch IDs.
- Verify product/batch totals agree before opening the recall.
- Mark selected positive-stock batches non-saleable.
- Do not change stock quantities or delete batches.
- An already held or mismatched batch must be reported rather than silently skipped.
- A recall case must return its ID/status and affected batch details.
- Reuse of the same key and payload returns `200`; a new recall returns `201`.
- Reuse of the key with another payload returns `409`.
- Do not store patient identifiers or clinical information in recall data.

### Release contract

```json
{
  "resolutionNote": "Manufacturer clearance verified"
}
```

Rules:

- Release is restricted to inventory writers.
- Reject expired positive-stock batches.
- An emptied batch may be recorded as resolved.
- Release must not reactivate a batch solely from a status field.
- Verify recall state, batch state, expiry, tenant, and saleability before release.
- Record the reviewed batch and audit action.

## 3. Inter-Store Batch Transfers

### Required endpoints

```text
GET  /api/pharmacy/inventory/transfers?page=0&size=50
GET  /api/pharmacy/inventory/transfers/{id}
POST /api/pharmacy/inventory/transfers
POST /api/pharmacy/inventory/transfers/{id}/dispatch
POST /api/pharmacy/inventory/transfers/{id}/receive
POST /api/pharmacy/inventory/transfers/{id}/cancel
```

### Create contract

```json
{
  "destinationTenantId": 8,
  "items": [
    {
      "batchId": 72,
      "quantity": 12
    }
  ]
}
```

Rules:

- Require `Idempotency-Key`.
- Resolve source tenant from authentication.
- Destination must be a pharmacy-enabled store in the same organization.
- Never trust a source tenant ID from the client.
- Request creation reserves no stock.
- Quantities must be positive integers.
- Product/batch totals must remain consistent.

### Dispatch rules

- Only a source store manager/authorized inventory writer may dispatch.
- Deduct dispatched quantity atomically from source batch and source product totals.
- Update both stock movement ledgers.
- Preserve batch number, expiry, and saleability identity.
- Cancel is allowed only before dispatch.

### Receive contract

```json
{
  "items": [
    {
      "transferItemId": 91,
      "receivedQuantity": 10,
      "discrepancyReason": "Two units missing from sealed carton"
    }
  ]
}
```

Rules:

- Include every transfer item exactly once.
- Received quantity is zero through dispatched quantity and cannot exceed it.
- If quantity is short, require a clear discrepancy reason.
- Credit only physically received units to destination stock.
- Record expected quantity, received quantity, and discrepancy separately.
- Destination must verify product SKU, name, pack size, batch number, and expiry.
- Existing held legacy batches or mismatched expiry block receipt.
- Only destination manager/authorized inventory writer may receive.
- Source manager must not receive a transfer.

## 4. Bank Statement Reconciliation

### Required endpoints

```text
GET  /api/pharmacy/procurement/reconciliations/bank-statements?page=0&size=50
GET  /api/pharmacy/procurement/reconciliations/bank-statements/{id}
POST /api/pharmacy/procurement/reconciliations/bank-statements
POST /api/pharmacy/procurement/reconciliations/bank-statements/{statementId}/lines/{lineId}/match
POST /api/pharmacy/procurement/reconciliations/bank-statements/{statementId}/lines/{lineId}/ignore
POST /api/pharmacy/procurement/reconciliations/bank-statements/{statementId}/complete
```

### Import contract

```json
{
  "statementReference": "APR-2026",
  "periodStart": "2026-04-01",
  "periodEnd": "2026-04-30",
  "entries": [
    {
      "transactionDate": "2026-04-04",
      "amount": 1250.00,
      "direction": "DEBIT",
      "externalReference": "UTR-EXAMPLE"
    }
  ]
}
```

Rules:

- Require `Idempotency-Key`.
- Accept at most 500 parsed JSON entries.
- Do not upload files or bank credentials.
- Validate period, date, amount, and `DEBIT`/`CREDIT` direction.
- Store sensitive external references securely; do not place them in analytics or application logs.
- Reuse of the same key/payload is replayable; changed payload returns `409`.
- Statement completion is blocked until every line is matched or ignored.

### Match contract

```json
{
  "supplierPaymentId": 321
}
```

Rules:

- Match only debit lines.
- Match only a same-tenant supplier payment.
- Amount must match exactly.
- One supplier payment cannot be matched twice.
- Matching must not create or change the original supplier payment.
- The supplier payment remains the source of truth.

### Ignore contract

```json
{
  "reason": "Bank fee or unrelated transaction"
}
```

Rules:

- Ignore is allowed for credits and unrelated transactions.
- Reason is required.
- Do not allow ignored lines to be completed without review.

## 5. Sales-Informed Replenishment Forecast

Endpoint:

```text
GET /api/pharmacy/inventory/replenishment-recommendations/forecast?coverageDays=14&page=0&size=50
```

Rules:

- `coverageDays` is optional, `1` through `90`, default `14`.
- Use the last 30 days of recorded `SALE` batch movements.
- Use positive saleable stock.
- Include remaining quantities on open and partially received purchase orders.
- Compute average daily sales × coverage days, less current saleable stock and open-order quantity.
- Use configured minimum stock as a floor.
- Flag inconsistent product/batch totals for review and return no order suggestion.
- Suggestions are advisory and must not create purchase orders.
- Do not infer lead time, pack multiples, future demand, or substitutions.

The original minimum-stock recommendation endpoint must remain unchanged:

```text
GET /api/pharmacy/inventory/replenishment-recommendations?page=0&size=50
```

## 6. Idempotency Requirements

Require idempotency keys for:

- Recall creation
- Transfer creation
- Stocktake submission
- Customer-return release
- Expired-stock disposal
- Purchase-order receipt
- Supplier payment
- Supplier return
- Bank statement import

For each mutation:

- Store the exact payload fingerprint and response.
- First success returns `201`.
- Matching replay returns `200`.
- Add or expose `idempotentReplay: true/false` in responses where the existing contract requires it.
- Reuse of a key with a different payload returns `409`.
- Never generate a duplicate transaction after a network timeout.

## 7. Transaction and Ledger Requirements

Implement these mutations atomically:

- Batch receipt
- Stocktake reconciliation
- Customer-return release
- Expired disposal
- Recall hold/release
- Transfer dispatch/receive
- Supplier return

A mutation must update all required quantities and ledgers in one transaction:

- Batch quantity
- Aggregate product quantity
- Movement history
- Related procurement or recall/transfer status

No quantity update may succeed without its matching audit and movement record.

## 8. Frontend Cross-Check Requirements

The frontend already implements:

- Pharmacy batch register
- Movement history
- Stocktakes
- Held customer-return inspection
- Expired disposal
- Minimum-stock replenishment view
- Expiry action queue and create flow
- Supplier procurement

The backend must therefore provide stable response fields that support these views, including:

- Existing paged Spring `Page` metadata
- `content`
- Batch `id`, `batchNumber`, `expiryDate`, `availableQuantity`, `saleableQuantity`, `legacyBatch`
- Replenishment `productId`, `productName`, `sku`, `minimumStock`, `productQuantity`, `batchQuantity`, `saleableQuantity`, `inventoryConsistent`, `reviewRequired`, `suggestedOrderQuantity`, `basis`
- Expiry candidate and action IDs, versions, due dates, statuses, assignees, audit timestamps, and batch details

## 9. Backend Acceptance Tests

Add or run tests covering:

1. Tenant isolation for recall, transfer, expiry action, and reconciliation APIs.
2. Role denial for inventory/procurement mutations.
3. Recall holds selected batches without changing quantity.
4. Recall release rejects expired positive stock.
5. Transfer cannot cross organizations or invalid pharmacy stores.
6. Transfer dispatch reduces source stock once.
7. Short transfer receipt credits only received quantity and records discrepancy.
8. Transfer receipt preserves batch number and expiry.
9. Transfer source cannot receive or destination cannot dispatch.
10. Expiry action rejects expired/cross-tenant/duplicate/insufficient-stock batches.
11. Expiry action stale version returns `409`.
12. Terminal expiry actions cannot be reopened.
13. Reconciliation import supports 500 entries and rejects larger input.
14. Bank line match requires exact amount and same tenant.
15. One payment cannot be matched twice.
16. Statement completion is blocked until every line is reviewed.
17. Idempotent recall/transfer/import retries do not duplicate mutations.
18. Reused idempotency keys with changed payload return `409`.
19. Replenishment forecast excludes held, expired, recalled, and inconsistent stock from saleable suggestions.
20. Inconsistent product/batch totals are flagged and produce no order suggestion.

## 10. Delivery Format

Please provide:

- Controller and DTO changes
- Service and repository changes
- Flyway migration changes, if required
- Idempotency persistence changes
- Unit and integration tests
- Exact JSON response examples
- A list of unresolved dependencies or missing existing APIs

Do not implement frontend-only patient, prescription, controlled-drug, or regulatory feed features unless separately specified.

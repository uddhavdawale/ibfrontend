# Retail 365: Medical and Pharmacy Store User Guide

## 1. About this guide

This guide explains how to use Retail 365 for the complete pharmacy stock and supplier process.

It covers:

- Supplier and purchase-order management
- Receiving deliveries and creating batch stock
- Supplier invoices and payments
- Supplier stock returns
- Physical stocktaking
- Customer-return inspection and release
- Expired-stock disposal
- Purchase-order cancellation

These features are available only for MEDICAL and PHARMACY stores.

## 2. Who can use these features

The following roles can change pharmacy stock and procurement records:

- Store Admin
- Store Manager
- Inventory Manager

Other users may view information if their existing role allows inventory access, but they cannot make stock-changing entries.

## 3. Open pharmacy features

1. Sign in to Retail 365.
2. Open the Dashboard.
3. Select **Inventory** for batch stock, expiry, movement history, stocktaking, held customer returns, and expired disposals.
4. Select **Procurement** for suppliers and purchase orders.

If these screens are missing, confirm that:

- The store type is MEDICAL or PHARMACY
- Pharmacy inventory is enabled for the store
- The signed-in user has an allowed role

## 4. Supplier management

### Add a supplier

1. Open **Procurement**.
2. Select **New supplier**.
3. Enter the supplier name. It is required.
4. Enter optional contact name, phone, email, GSTIN, and address.
5. Select **Save supplier**.

The supplier list includes active and inactive suppliers.

Inactive suppliers remain visible for reference but cannot be selected for a new purchase order.

### Supplier information

- Supplier name: Distributor or company name
- Contact name: Accounts person or supplier contact
- Phone: Supplier phone number
- Email: Supplier email address
- GSTIN: Supplier GST number
- Address: Supplier location or office address

Do not enter patient details or prescription information in supplier fields.

## 5. Create a purchase order

A purchase order records the medicine stock you plan to buy.

1. Open **Procurement**.
2. Select **New purchase order**.
3. Choose an active supplier.
4. Enter a unique purchase-order number.
5. Add each product once.
6. Enter quantity, unit cost, and tax percentage for every line.
7. Add notes if needed.
8. Select **Create order**.

Creating a purchase order does not add stock.

### Rules

- Use a unique PO number.
- Enter a positive whole-number quantity.
- Unit cost must be zero or more.
- Tax percentage must be from 0 to 100.
- Do not enter the same product twice in the same order.

## 6. Receive goods and create a GRN

Use this process only after goods physically arrive.

1. Open the purchase order.
2. Select **Receive**.
3. Enter the supplier delivery reference if available.
4. Add each physical lot separately.
5. Enter:
   - Purchase-order item
   - Batch number
   - Expiry date
   - Received quantity
6. Select **Confirm receipt**.

The system creates the GRN number automatically.

### Partial delivery

If only part of an order arrives:

1. Receive the quantity that has arrived.
2. Keep the remaining quantity for the next delivery.
3. The order remains **Partially Received** until all quantity is received.

Do not receive more than the remaining quantity on the order.

### Batch checks

Before saving:

- Match the batch number with the physical packs.
- Match the expiry date with the pack.
- Expiry must be today or later.
- Repeat an existing batch only if it has the same expiry date.

If the screen times out:

1. Refresh the order.
2. Check the GRN and received quantity.
3. Submit again only if the delivery is not recorded.

## 7. Record a supplier invoice

Record the supplier invoice after at least one unit of the order has been received.

1. Open the purchase order.
2. Select **Supplier invoice**.
3. Enter the invoice number.
4. Enter the invoice date.
5. Enter the actual supplier invoice amount.
6. Enter a due date if applicable.
7. Select **Record invoice**.

Enter the amount printed on the supplier invoice. Do not calculate or replace it with an estimate.

The full order can be received after the invoice, or invoicing can happen during a partial delivery.

## 8. Record a supplier payment

Use this process when money is paid to the supplier.

1. Open the purchase order.
2. Review the outstanding amount and supplier credit.
3. Select **Payment**.
4. Enter the amount paid.
5. Select the payment method:
   - Cash
   - Bank transfer
   - UPI
   - Card
   - Cheque
   - Other
6. Enter a reference number if available.
7. Select **Confirm payment**.

Do not enter more than the allowed outstanding amount.

Supplier payments are separate from customer collection and cash-handover records.

## 9. Return stock to a supplier

Use this process when stock is physically sent back to the supplier.

The supplier invoice must already be recorded.

1. Open the purchase order.
2. Select **Supplier return**.
3. Enter the supplier credit-note number.
4. Enter the reason for return.
5. Select the purchase-order item.
6. Select the batch.
7. Enter the quantity returned.
8. Select **Confirm supplier return**.

The system reduces batch stock and product stock and increases supplier credit.

The credit amount is calculated automatically from order cost and tax.

Do not enter a fake credit-note number. Wait until the supplier gives a credit note.

## 10. Cancel a purchase order

An order can be cancelled only if:

- No goods have been received
- No supplier invoice is recorded
- No supplier payment is recorded

Steps:

1. Open the purchase order.
2. Select **Cancel**.
3. Confirm the cancellation.

The order is then marked **Cancelled** and cannot receive stock.

## 11. Physical stocktake

Use stocktaking to compare the system quantity with stock physically found on the shelf.

1. Open **Inventory**.
2. Select **Physical count**.
3. Select the batch.
4. Enter the system quantity shown before counting.
5. Enter the physically counted quantity.
6. Enter a reason, such as month-end physical count.
7. Confirm the stocktake.

### Stocktake rules

- Count only batches that staff physically check.
- A batch can be submitted once in a stocktake.
- Enter quantities as whole numbers.
- Unknown stock must be received through the proper stock receipt process.

If stock changed between counting and submission, refresh the batch register and recount. Do not use old quantity information.

## 12. Inspect and release customer-return stock

Customer-returned stock is held and cannot be sold until it passes inspection.

1. Open **Inventory**.
2. Select **Customer returns**.
3. Open the held batch.
4. Select **Inspect and release**.
5. Check the actual manufacturer pack.
6. Enter or confirm:
   - Batch number
   - Expiry date
   - Inspected quantity
   - Inspection note
7. Confirm the release.

The quantity released becomes saleable. The held quantity is reduced.

Do not copy information only from a customer statement. Check the physical pack.

Do not enter this process when the customer return is not yet inspected.

Customer refund and supplier processes are separate from customer-return stock release.

## 13. Dispose of expired stock

Use this process only for expired stock that is physically being removed.

1. Open **Inventory**.
2. Find the expired batch.
3. Select **Dispose expired**.
4. Enter the quantity to dispose.
5. Select a disposal method:
   - Approved disposal provider
   - Internal destruction
   - Other approved process
6. Enter the reason.
7. Enter the disposal reference if available.
8. Confirm the disposal.

Expired disposals reduce the batch quantity and update the movement history.

Do not use expired-stock disposal for goods being returned to a supplier. Supplier returns create supplier credit; expired disposals do not.

Only expired, positive-quantity batches can be disposed using this process.

## 14. Order and payable statuses

### Purchase-order statuses

| Status | Meaning |
|---|---|
| Ordered | No stock has been received |
| Partially Received | Some stock has been received |
| Received | All ordered quantity has been received |
| Cancelled | Order was cancelled before receipt |

### Payable statuses

| Status | Meaning |
|---|---|
| Unbilled | No supplier invoice has been recorded |
| Unpaid | Invoice exists but has no payment or credit |
| Partially Settled | Part of the invoice is paid or credited |
| Settled | Payment and credit fully cover the invoice |
| Credit Balance | Payment or credit is more than the invoice |

## 15. Payable totals

- **Invoice amount:** Actual supplier bill amount
- **Paid amount:** Supplier payments already recorded
- **Credit amount:** Supplier credit from goods returned
- **Outstanding amount:** Amount still payable
- **Supplier credit:** Extra credit remaining after the invoice is covered

## 16. Batch and stock status

- **Saleable:** Batch can be allocated for a sale
- **Expiring:** Batch expiry is within the configured warning period
- **Expired:** Batch cannot be sold
- **Held:** Batch is awaiting inspection or verification
- **Legacy:** Migrated batch that may require verification
- **Depleted:** Batch quantity is zero

## 17. If an error appears

### 400: Invalid information

Check:

- Required fields
- Positive quantities
- Valid expiry date
- Invoice and due dates
- Payment limits
- Return quantity
- Disposal quantity and method

### 401: Sign-in required

Sign in again because the session may have ended.

### 403: No permission

Your role does not allow the action. Ask an authorized Store Admin or manager.

### 404: Record not found

Refresh the page. The supplier, order, product, or batch may no longer be available.

### 409: Conflict

This means that a value changed or a duplicate/retry conflict occurred.

Refresh the:

- Purchase order
- Supplier payable
- Batch register
- Stock movement history

Do not silently submit a changed or replacement action.

### Timeout or no network response

The action may have been saved even when the screen did not show success.

1. Refresh the relevant order or inventory.
2. Check GRN, received quantity, payment, return, held stock, or disposal history.
3. Submit again only if you are sure the action was not saved.
4. For receipt, payment, return, stocktake, customer-return release, and disposal, retry with the same information and same idempotency request.

## 18. Daily pharmacy checklist

### Before purchase

- Confirm supplier is active
- Confirm product quantity and cost
- Use a unique PO number

### Before receiving stock

- Check physical goods
- Verify batch number and expiry date
- Enter only quantities physically received

### Before invoicing

- Check the supplier invoice number
- Enter the actual invoice amount
- Check invoice and due dates

### Before payment

- Check outstanding amount
- Select the correct method
- Enter the reference number
- Verify the payment after saving

### Before supplier return

- Confirm the goods physically left the store
- Confirm batch and quantity
- Obtain the supplier credit-note number

### Before stocktaking

- Count actual physical stock
- Start from the current system quantity
- Recount if stock changed during the process

### Before customer-return release

- Inspect the physical pack
- Verify batch and expiry
- Confirm held quantity
- Add a clear inspection note

### Before expired-stock disposal

- Confirm the batch is expired
- Confirm the disposal quantity
- Select an approved method
- Record a clear reason and reference

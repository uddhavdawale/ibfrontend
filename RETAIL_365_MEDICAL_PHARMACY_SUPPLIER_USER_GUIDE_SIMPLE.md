# Retail 365: Supplier Procurement User Guide

## 1. What this guide explains

This guide explains how to buy medicines and other pharmacy stock from suppliers.

You can use this process to:

- Add and manage suppliers
- Create purchase orders
- Record goods received
- Save supplier invoice details
- Record supplier payments
- Return damaged or unwanted stock
- Cancel an order that has not been received

This feature appears only for medical and pharmacy stores.

## 2. Who can use it

The following users can manage procurement:

- Store Admin
- Store Manager
- Inventory Manager

Other users can open the inventory pages if their role allows, but they may not be able to create or change procurement records.

## 3. Open Supplier Procurement

1. Sign in to Retail 365.
2. Open the Dashboard.
3. Select **Procurement** from the left menu.
4. Use the suppliers and purchase orders sections to begin.

If **Procurement** is not visible, confirm that:

- The store is marked as MEDICAL or PHARMACY
- Your user role is allowed to use procurement

## 4. Add a supplier

1. Select **New supplier**.
2. Enter the supplier name. This field is required.
3. Enter optional details such as contact person, phone number, email, GSTIN, and address.
4. Select **Save supplier**.

### Supplier details

- **Name:** Name of the distributor or supplier
- **Contact name:** Person or accounts desk you work with
- **Phone:** Supplier phone number
- **Email:** Supplier email address
- **GSTIN:** Supplier GST registration number
- **Address:** Supplier address

Inactive suppliers remain visible but cannot be used for a new purchase order.

## 5. Create a purchase order

A purchase order is a record of the medicines or products you want to buy.

1. Select **New purchase order**.
2. Choose an active supplier.
3. Enter a unique purchase-order number, such as `PO-2026-0042`.
4. Add one or more products.
5. For each product, enter:
   - Quantity
   - Cost per unit
   - Tax percentage
6. Add notes if needed.
7. Select **Create order**.

The order does not add stock to the inventory. Stock is added only after you record a delivery.

### Important

- Do not use the same PO number twice.
- Do not enter the same product twice on one order.
- Quantity must be a positive whole number.
- The tax percentage must be between 0 and 100.

## 6. Receive a delivery

Use this step when stock physically arrives from the supplier.

1. Open the purchase order.
2. Select **Receive**.
3. Enter the supplier delivery or vehicle reference if available.
4. Add each physical lot separately.
5. Enter:
   - Purchase-order item
   - Batch number printed on the pack
   - Expiry date
   - Received quantity
6. Select **Confirm receipt**.

The system will create a GRN number automatically.

### Partial deliveries

If only part of the order arrives:

- Enter the quantity received now.
- The order remains **Partially Received**.
- When the remaining quantity arrives, open the order and receive it again.

Do not receive more quantity than the order allows.

### Batch and expiry checks

Before saving:

- Check that the batch number matches the physical boxes or packs.
- Check that the expiry date is correct.
- Expiry cannot be earlier than today.
- Repeat the batch number only if the expiry date is also the same.

If the screen times out or the result is unclear:

1. Refresh the purchase order.
2. Check whether the received quantity and GRN already exist.
3. Do not submit again unless you are sure that the delivery was not saved.

## 7. Record a supplier invoice

Record the supplier invoice after at least one part of the order has been received.

1. Open the purchase order.
2. Select **Supplier invoice**.
3. Enter:
   - Supplier invoice number
   - Invoice date
   - Invoice amount
   - Due date, if the supplier has given one
4. Select **Record invoice**.

Enter the actual amount shown on the supplier invoice.

Do not add or replace this amount based on your own estimate.

The invoice number must be unique for that supplier in your store.

## 8. Record a supplier payment

Use this step when payment is made to the supplier.

1. Open the purchase order.
2. Check the outstanding amount and supplier credit.
3. Select **Payment**.
4. Enter the payment amount.
5. Choose the payment method:
   - Cash
   - Bank transfer
   - UPI
   - Card
   - Cheque
   - Other
6. Enter the transaction or reference number if available.
7. Select **Confirm payment**.

### Payment reminder

- Do not enter more than the outstanding amount unless a supplier credit is being handled by the system.
- Wait for the screen to confirm that the payment was recorded.
- Refresh the order if the result is unclear.
- Do not enter the payment again if it already appears in the order history.

Customer cash collections and supplier payments are separate. Supplier payments do not change customer balances.

## 9. Return stock to the supplier

Use this process only for goods physically returned to the supplier.

The supplier invoice must already be recorded before a supplier return can be saved.

1. Open the purchase order.
2. Select **Supplier return**.
3. Enter the supplier credit-note number.
4. Enter the reason for return.
5. Select the purchase-order item.
6. Select the batch that is being returned.
7. Enter the returned quantity.
8. Select **Confirm supplier return**.

The system will reduce:

- The batch quantity
- The total product quantity
- The supplier outstanding amount

The supplier credit is calculated automatically from the order cost and tax.

Do not enter a made-up credit-note number. If the supplier has not issued a credit note, record the return later.

## 10. Cancel a purchase order

An order can be cancelled only if:

- No goods have been received
- No supplier invoice has been added
- No supplier payment has been recorded

To cancel:

1. Open the purchase order.
2. Select **Cancel**.
3. Read the confirmation message.
4. Select **Cancel order**.

Cancelled orders cannot be used to receive stock or record payments.

## 11. Status meanings

| Status | Meaning |
|---|---|
| Ordered | Purchase order created, but stock is not received yet |
| Partially Received | Some stock has arrived |
| Received | All ordered quantity has arrived |
| Cancelled | Order was cancelled before it was received |
| Unbilled | No supplier invoice has been recorded |
| Unpaid | Invoice is recorded, but no payment or credit has been applied |
| Partially Settled | Part of the invoice has been paid or credited |
| Settled | Invoice is fully paid and credited |
| Credit Balance | Payment or credit is more than the invoice amount |

## 12. Understanding payable totals

### Invoice amount

The actual amount on the supplier invoice.

### Paid amount

Payments already recorded for the invoice.

### Credit amount

Value of goods returned to the supplier.

### Outstanding amount

Amount still payable to the supplier.

### Supplier credit

Extra credit remaining after the invoice is fully covered.

## 13. If an error appears

### 400: Invalid information

Check that:

- Required fields are filled
- Quantity is valid
- Batch expiry is today or later
- Dates are correct
- Payment or return quantity is within the allowed limit

### 401: Sign-in required

Your session may have ended. Sign in again.

### 403: No permission

Your user role does not allow that action. Ask a Store Admin or authorized manager for help.

### 404: Record not found

The supplier, order, product, or batch may no longer be available. Refresh the page and check the record again.

### 409: Conflict

Possible reasons include:

- Duplicate purchase-order or invoice number
- Attempt to change an already fixed invoice
- Reusing a retry key with different information
- Stock or order quantity has changed
- Supplier, batch, or order is no longer in the expected state

Do not repeat the action blindly. Refresh the order and inventory before continuing.

### Internet or timeout problem

The action may have succeeded even if the page did not show confirmation.

1. Check the order history, stock, or payable amount.
2. Refresh the page.
3. Submit again only if you are sure the previous action did not save.
4. For receipts, payments, and returns, use the same retry key and the same information for an uncertain submission.

## 14. Daily working checklist

Before creating an order:

- Confirm supplier is active
- Confirm product and quantity
- Use a unique PO number

Before receiving stock:

- Match physical packs to the purchase order
- Verify batch number and expiry date
- Enter only quantities actually received

Before recording an invoice:

- Enter the supplier's actual invoice number and amount
- Confirm the invoice date
- Check the due date

Before making a payment:

- Check the outstanding amount
- Enter the correct payment method and reference
- Refresh and verify the payment after saving

Before returning stock:

- Confirm stock is physically with the store
- Confirm the batch and quantity
- Obtain the supplier credit-note number

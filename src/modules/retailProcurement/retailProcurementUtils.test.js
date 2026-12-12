import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRetailPurchaseOrderLine,
  canCancelRetailPurchaseOrder,
  estimateRetailReturnCredit,
  formatRetailOrderEquivalent,
  getRetailPage,
  isRetailPurchaseOrderNumber,
  isRetailSupplierInvoiceNumber,
} from './retailProcurementUtils.js';

test('reads paginated Spring responses and supplier-ledger entries', () => {
  assert.deepEqual(getRetailPage({
    content: [{ id: 1 }],
    number: 0,
    totalElements: 21,
    totalPages: 3,
  }), {
    content: [{ id: 1 }],
    number: 0,
    totalElements: 21,
    totalPages: 3,
  });
  assert.deepEqual(getRetailPage({ entries: { content: [{ id: 2 }], totalPages: 2 } }).content, [{ id: 2 }]);
  assert.deepEqual(getRetailPage({
    entries: [{ id: 3 }],
    page: 1,
    totalItems: 51,
    totalPages: 2,
  }), {
    content: [{ id: 3 }],
    number: 1,
    totalElements: 51,
    totalPages: 2,
  });
});

test('shows order-to-stock conversion and sends the selected unit', () => {
  const product = {
    inventoryUnit: 'piece',
    purchaseUnit: 'carton',
    unitsPerPurchaseUnit: 12,
  };
  assert.equal(formatRetailOrderEquivalent(3, product, 'carton'), '36 pieces');
  assert.equal(formatRetailOrderEquivalent(3, product, 'piece'), '3 pieces');
  assert.deepEqual(buildRetailPurchaseOrderLine({
    productId: '842',
    quantity: '3',
    quantityUnit: 'carton',
    unitCost: '48',
    taxRate: '5',
  }), {
    productId: 842,
    quantity: 3,
    quantityUnit: 'carton',
    unitCost: 48,
    taxRate: 5,
  });
});

test('omits optional retail line fields and validates server PO number format', () => {
  assert.deepEqual(buildRetailPurchaseOrderLine({
    productId: '842',
    quantity: '3',
    unitCost: '48',
    quantityUnit: '',
    taxRate: '',
  }), {
    productId: 842,
    quantity: 3,
    unitCost: 48,
  });
  assert.equal(isRetailPurchaseOrderNumber('PO202612-33'), true);
  assert.equal(isRetailPurchaseOrderNumber('PO-20261211-UUID'), false);
  assert.equal(isRetailSupplierInvoiceNumber('CUPINC261212--46'), true);
  assert.equal(isRetailSupplierInvoiceNumber('SI-20261212-UUID'), false);
});

test('estimates returns in the saved inventory unit and gates PO cancellation', () => {
  assert.equal(estimateRetailReturnCredit({
    unitCost: 300,
    unitsPerOrderUnit: 12,
    taxRate: 5,
  }, 3), 78.75);
  assert.equal(canCancelRetailPurchaseOrder({
    status: 'ORDERED',
    items: [{ receivedQuantity: 0 }],
    payments: [],
  }), true);
  assert.equal(canCancelRetailPurchaseOrder({
    status: 'PARTIALLY_RECEIVED',
    items: [{ receivedQuantity: 1 }],
    payments: [],
  }), false);
});

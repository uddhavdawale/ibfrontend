import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPurchaseOrderLinePayload,
  formatPackStock,
  formatQuantityWithUnit,
  formatReceivedQuantities,
  generatePurchaseOrderNumber,
  generateSupplierInvoiceReference,
  getApiErrorMessage,
  getInventoryUnit,
  getProductUnitConfiguration,
  isMedicalPharmacyStoreProfile,
} from './pharmacyUnits.js';

test('formats purchase and inventory quantities without converting them in the client', () => {
  assert.equal(formatQuantityWithUnit(1, 'strip'), '1 strip');
  assert.equal(formatQuantityWithUnit(12, 'tablet'), '12 tablets');
  assert.equal(formatQuantityWithUnit(3, 'tablet'), '3 tablets');
  assert.equal(formatQuantityWithUnit(9, 'tablet'), '9 tablets');
  assert.equal(
    formatReceivedQuantities({
      quantity: 1,
      orderedUnit: 'strip',
      inventoryQuantity: 12,
      inventoryUnit: 'tablet',
    }),
    'Received: 1 strip (12 tablets)',
  );
  assert.equal(
    formatPackStock({
      fullPurchaseUnitQuantity: 0,
      looseInventoryUnitQuantity: 9,
      purchaseUnit: 'strip',
      inventoryUnit: 'tablet',
    }),
    '0 strips + 9 tablets loose',
  );
  assert.equal(formatPackStock({
    fullPurchaseUnitQuantity: 0,
    looseInventoryUnitQuantity: 9,
    product: { purchaseUnit: 'strip', inventoryUnit: 'tablet' },
  }), '0 strips + 9 tablets loose');
});

test('preserves the legacy 1:1 unit defaults', () => {
  assert.deepEqual(getProductUnitConfiguration({
    unit: 'unit',
    inventoryUnit: 'unit',
    purchaseUnit: 'unit',
    unitsPerPurchaseUnit: 1,
  }), {
    inventoryUnit: 'unit',
    purchaseUnit: 'unit',
    unitsPerPurchaseUnit: 1,
  });
  assert.deepEqual(getProductUnitConfiguration({}), {
    inventoryUnit: 'unit',
    purchaseUnit: 'unit',
    unitsPerPurchaseUnit: 1,
  });
});

test('uses the default unit before a receipt product is selected', () => {
  assert.equal(getInventoryUnit(null), 'unit');
});

test('builds a purchase line in the configured supplier unit', () => {
  assert.deepEqual(
    buildPurchaseOrderLinePayload(
      { productId: '842', quantity: '1', unitCost: '48.00', taxRate: '5.00' },
      { inventoryUnit: 'tablet', purchaseUnit: 'strip', unitsPerPurchaseUnit: 12 },
    ),
    { productId: 842, quantity: 1, quantityUnit: 'strip', unitCost: 48, taxRate: 5 },
  );
});

test('generates a date-stamped PO number with a unique suffix', () => {
  const date = new Date(2026, 11, 10);
  assert.equal(
    generatePurchaseOrderNumber(date, 'unique-id'),
    'PO-20261210-UNIQUE-ID',
  );
  assert.notEqual(
    generatePurchaseOrderNumber(date, 'first-id'),
    generatePurchaseOrderNumber(date, 'second-id'),
  );
});

test('generates a date-stamped internal supplier invoice reference', () => {
  assert.equal(
    generateSupplierInvoiceReference(new Date(2026, 11, 10), 'unique-id'),
    'SI-20261210-UNIQUE-ID',
  );
});

test('enables package-unit controls only for medical and pharmacy store profiles', () => {
  assert.equal(isMedicalPharmacyStoreProfile({ storeType: 'MEDICAL_STORE' }), true);
  assert.equal(isMedicalPharmacyStoreProfile({ shopType: 'pharmacy' }), true);
  assert.equal(isMedicalPharmacyStoreProfile({ businessType: 'KIRANA' }), false);
  assert.equal(isMedicalPharmacyStoreProfile({ pharmacyInventoryEnabled: true }), true);
});

test('keeps server validation, authorization, and conflict errors distinct', () => {
  assert.equal(getApiErrorMessage(400, 'Insufficient stock.'), 'Validation error: Insufficient stock.');
  assert.equal(getApiErrorMessage(403, 'Store access is restricted.'), 'Access denied. Store access is restricted.');
  assert.equal(getApiErrorMessage(409, 'Inventory changed.'), 'Conflict: Inventory changed.');
});

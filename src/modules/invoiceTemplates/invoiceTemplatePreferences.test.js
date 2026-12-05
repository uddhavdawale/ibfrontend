import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_INVOICE_APPEARANCE,
  getInvoiceAppearanceStorageKey,
  getInvoicePdfTheme,
  normalizeInvoiceAppearance,
  readInvoiceAppearance,
  saveInvoiceAppearance,
} from './invoiceTemplatePreferences.js';

const createStorage = () => {
  const values = new Map([
    ['user', JSON.stringify({
      tenantId: 'tenant-4',
      storeId: 'store-8',
      userId: 'user-12',
    })],
  ]);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
};

test('keeps the existing classic template as the default and validates custom settings', () => {
  assert.deepEqual(normalizeInvoiceAppearance(), DEFAULT_INVOICE_APPEARANCE);
  assert.deepEqual(normalizeInvoiceAppearance({
    templateId: 'unknown',
    accentColor: 'url(javascript:alert(1))',
  }), DEFAULT_INVOICE_APPEARANCE);

  const classicTheme = getInvoicePdfTheme(DEFAULT_INVOICE_APPEARANCE);
  assert.deepEqual(classicTheme.headerFill, [27, 141, 84]);
  assert.deepEqual(classicTheme.tableHeaderFill, [27, 141, 84]);
  assert.deepEqual(classicTheme.headerText, [255, 255, 255]);
});

test('stores invoice appearance per tenant, store, and user without a backend request', () => {
  const storage = createStorage();
  const appearance = { templateId: 'modern', accentColor: '#aabbcc' };
  assert.deepEqual(saveInvoiceAppearance(appearance, storage), appearance);
  assert.deepEqual(readInvoiceAppearance(storage), appearance);

  assert.notEqual(
    getInvoiceAppearanceStorageKey({ tenantId: 'tenant-4', storeId: 'store-8', userId: 'user-12' }),
    getInvoiceAppearanceStorageKey({ tenantId: 'tenant-4', storeId: 'store-9', userId: 'user-12' }),
  );
  assert.notEqual(
    getInvoiceAppearanceStorageKey({ tenantId: 'tenant-4', storeId: 'store-8', userId: 'user-12' }),
    getInvoiceAppearanceStorageKey({ tenantId: 'tenant-4', storeId: 'store-8', userId: 'user-13' }),
  );
});

test('adapts PDF colors for modern and minimal layouts while retaining the selected accent', () => {
  const appearance = { templateId: 'minimal', accentColor: '#f4d03f' };
  const minimalTheme = getInvoicePdfTheme(appearance);
  assert.deepEqual(minimalTheme.headerFill, [255, 255, 255]);
  assert.deepEqual(minimalTheme.accent, [244, 208, 63]);
  assert.deepEqual(minimalTheme.tableHeaderText, [15, 23, 42]);

  const modernTheme = getInvoicePdfTheme({ ...appearance, templateId: 'modern' });
  assert.deepEqual(modernTheme.headerFill, [15, 23, 42]);
  assert.deepEqual(modernTheme.headerAccent, [244, 208, 63]);
});

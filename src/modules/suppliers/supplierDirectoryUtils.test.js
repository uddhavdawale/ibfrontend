import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSupplierDirectoryPage } from './supplierDirectoryUtils.js';

test('normalizes store supplier pages and preserves supplier records', () => {
  const supplier = { id: 8, name: 'Local Foods', phone: '12345', active: true };
  const result = normalizeSupplierDirectoryPage({
    content: [supplier],
    number: 1,
    totalPages: 3,
    totalElements: 101,
  }, 1);

  assert.deepEqual(result, {
    suppliers: [supplier],
    page: 1,
    totalPages: 3,
    totalElements: 101,
  });
});

test('supports wrapped and empty supplier pages', () => {
  assert.equal(normalizeSupplierDirectoryPage({
    data: { content: [], number: 0, totalPages: 0, totalElements: 0 },
  }).totalPages, 1);
});

test('rejects malformed supplier page responses', () => {
  assert.throws(
    () => normalizeSupplierDirectoryPage({ content: 'not-a-list', totalPages: 1 }),
    /invalid pagination data/,
  );
});

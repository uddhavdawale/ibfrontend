import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupplierLedgerQuery,
  normalizeSupplierLedgerPage,
} from './supplierLedgerUtils.js';

const validPayload = {
  content: [{
    id: 'entry-1',
    supplierKey: 'RETAIL:12',
    supplierName: 'Northwind Supplies',
    moduleType: 'RETAIL',
    sourceType: 'RETAIL_PURCHASE_RECEIPT',
    sourceId: 'GRN-2',
    entryType: 'BILL',
    date: '2026-04-04',
    balanceDelta: 125,
    description: 'Goods received',
    openingBalance: 0,
    closingBalance: 125,
  }],
  page: { number: 0, size: 25, totalElements: 1, totalPages: 1 },
  summary: {
    billed: 125,
    paid: 0,
    supplierCredits: 25,
    openingBalance: 40,
    balance: 125,
    outstandingPayable: 125,
    supplierCredit: 0,
    supplierCount: 1,
  },
  supplierOptions: [{ key: 'RETAIL:12', supplierType: 'RETAIL', supplierId: 12, supplierName: 'Northwind Supplies' }],
};

test('builds scoped filters without tenant parameters and omits pagination for export', () => {
  const query = buildSupplierLedgerQuery({
    page: 2,
    size: 50,
    search: '  chair  ',
    supplierKey: 'PHARMACY:5',
    from: '2026-01-01',
    to: '2026-01-31',
  });
  assert.equal(query.get('page'), '2');
  assert.equal(query.get('size'), '50');
  assert.equal(query.get('search'), 'chair');
  assert.equal(query.get('supplierKey'), 'PHARMACY:5');
  assert.equal(query.get('from'), '2026-01-01');
  assert.equal(query.get('to'), '2026-01-31');
  assert.equal(query.has('tenantId'), false);

  const exportQuery = buildSupplierLedgerQuery({
    search: 'invoice',
    supplierKey: 'RETAIL:12',
    includePagination: false,
  });
  assert.equal(exportQuery.get('search'), 'invoice');
  assert.equal(exportQuery.get('supplierKey'), 'RETAIL:12');
  assert.equal(exportQuery.has('page'), false);
  assert.equal(exportQuery.has('size'), false);
});

test('normalizes valid rows while preserving source and amount semantics', () => {
  const result = normalizeSupplierLedgerPage(validPayload, 0, 25);
  assert.equal(result.rows[0].balanceDelta, 125);
  assert.equal(result.rows[0].sourceId, 'GRN-2');
  assert.equal(result.rows[0].supplierKey, 'RETAIL:12');
  assert.equal(result.summary.outstandingPayable, 125);
  assert.equal(result.summary.returns, 25);
  assert.equal(result.summary.opening, 40);
  assert.equal(result.supplierOptions[0].moduleType, 'RETAIL');
  assert.equal(result.supplierOptions[0].name, 'Northwind Supplies');
});

test('keeps suppliers visible in the selector when they have no ledger entries yet', () => {
  const result = normalizeSupplierLedgerPage({
    content: [],
    page: { number: 0, size: 25, totalElements: 0, totalPages: 0 },
    summary: {
      billed: 0,
      paid: 0,
      supplierCredits: 0,
      openingBalance: 0,
      balance: 0,
      outstandingPayable: 0,
      supplierCredit: 0,
      supplierCount: 0,
    },
    supplierOptions: [{
      key: 'RETAIL:12',
      supplierType: 'RETAIL',
      supplierId: 12,
      supplierName: 'Northwind Supplies',
    }],
  }, 0, 25);

  assert.equal(result.rows.length, 0);
  assert.equal(result.supplierOptions[0].name, 'Northwind Supplies');
});

test('rejects invalid pagination, supplier keys, and nonnumeric balances', () => {
  assert.throws(() => normalizeSupplierLedgerPage({
    ...validPayload,
    page: { ...validPayload.page, totalPages: 2 },
  }, 0, 25), /pagination details/);

  const invalidKeyPayload = structuredClone(validPayload);
  invalidKeyPayload.content[0].supplierKey = '12';
  assert.throws(() => normalizeSupplierLedgerPage(invalidKeyPayload, 0, 25), /supplier key/);

  const invalidBalancePayload = structuredClone(validPayload);
  invalidBalancePayload.content[0].closingBalance = 'not-a-number';
  assert.throws(() => normalizeSupplierLedgerPage(invalidBalancePayload, 0, 25), /closing balance/);
});

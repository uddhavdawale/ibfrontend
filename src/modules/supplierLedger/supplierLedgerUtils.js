const isFiniteNumber = (value) => (
  (typeof value === 'number' || typeof value === 'string')
  && String(value).trim() !== ''
  && Number.isFinite(Number(value))
);

const getFirst = (value, names) => {
  for (const name of names) {
    if (value?.[name] !== undefined && value[name] !== null) return value[name];
  }
  return undefined;
};

const requireNumber = (value, label) => {
  if (!isFiniteNumber(value)) throw new Error(`Supplier ledger API returned invalid ${label}.`);
  return Number(value);
};

const normalizeSupplierKey = (value) => {
  const key = String(value || '').trim();
  if (!/^(RETAIL|PHARMACY):[^:]+$/.test(key)) {
    throw new Error('Supplier ledger API returned an invalid supplier key.');
  }
  return key;
};

const normalizeSupplierOption = (option) => {
  const key = normalizeSupplierKey(getFirst(option, ['key', 'supplierKey']));
  const moduleType = String(getFirst(option, ['moduleType', 'module', 'supplierType']) || key.split(':')[0]).toUpperCase();
  const id = getFirst(option, ['id', 'supplierId']);
  const name = getFirst(option, ['name', 'supplierName']);
  if (!['RETAIL', 'PHARMACY'].includes(moduleType)
    || moduleType !== key.split(':')[0]
    || (typeof id !== 'string' && typeof id !== 'number')
    || String(id).trim() === ''
    || String(id) !== key.split(':')[1]
    || typeof name !== 'string') {
    throw new Error('Supplier ledger API returned an invalid supplier option.');
  }
  return { key, moduleType, id, name };
};

const normalizeSupplierLedgerRow = (row) => {
  const id = getFirst(row, ['id', 'entryId']);
  const supplierKey = normalizeSupplierKey(getFirst(row, ['supplierKey', 'supplierIdentifier', 'supplierId']));
  const supplierName = row?.supplierName;
  const moduleType = String(getFirst(row, ['moduleType', 'supplierModule', 'supplierModuleType']) || supplierKey.split(':')[0]).toUpperCase();
  const date = getFirst(row, ['date', 'entryDate', 'transactionDate', 'businessDate', 'createdAt']);
  const entryType = getFirst(row, ['entryType', 'type']);
  const description = getFirst(row, ['description', 'entryDescription']);
  const sourceType = getFirst(row, ['sourceType', 'referenceType', 'sourceReferenceType']);
  const sourceId = getFirst(row, ['sourceId', 'referenceId', 'sourceReferenceId']);
  if ((typeof id !== 'string' && typeof id !== 'number')
    || String(id).trim() === ''
    || typeof supplierName !== 'string'
    || !['RETAIL', 'PHARMACY'].includes(moduleType)
    || moduleType !== supplierKey.split(':')[0]
    || typeof date !== 'string'
    || !date.trim()
    || Number.isNaN(Date.parse(date))
    || typeof entryType !== 'string'
    || typeof description !== 'string'
    || (sourceType !== undefined && sourceType !== null && typeof sourceType !== 'string')
    || (sourceId !== undefined && sourceId !== null && typeof sourceId !== 'string' && typeof sourceId !== 'number')) {
    throw new Error('Supplier ledger API returned an invalid ledger row.');
  }

  return {
    id,
    supplierKey,
    supplierName,
    moduleType,
    sourceType: sourceType ? String(sourceType) : '',
    sourceId: sourceId === undefined || sourceId === null ? '' : String(sourceId),
    entryType,
    date,
    balanceDelta: requireNumber(row.balanceDelta, 'balance change'),
    description,
    openingBalance: requireNumber(row.openingBalance, 'opening balance'),
    closingBalance: requireNumber(row.closingBalance, 'closing balance'),
  };
};

const normalizeSummary = (summary) => {
  const result = {
    billed: requireNumber(getFirst(summary, ['billed', 'billedTotal', 'totalBilled', 'filteredBilled']), 'billed total'),
    paid: requireNumber(getFirst(summary, ['paid', 'paidTotal', 'totalPaid', 'filteredPaid']), 'paid total'),
    returns: requireNumber(getFirst(summary, ['returns', 'returnTotal', 'returnedTotal', 'totalReturns', 'filteredReturns', 'filteredReturn', 'supplierCredits']), 'return total'),
    opening: requireNumber(getFirst(summary, ['opening', 'openingTotal', 'openingBalanceTotal', 'totalOpening', 'filteredOpening', 'openingBalance']), 'opening total'),
    balance: requireNumber(getFirst(summary, ['balance', 'currentBalance']), 'current balance'),
    outstandingPayable: requireNumber(getFirst(summary, ['outstandingPayable', 'currentOutstandingPayable']), 'outstanding payable'),
    supplierCredit: requireNumber(getFirst(summary, ['supplierCredit', 'currentSupplierCredit']), 'supplier credit'),
  };
  const supplierCount = requireNumber(getFirst(summary, ['supplierCount', 'totalSuppliers']), 'supplier count');
  if (!Number.isInteger(supplierCount) || supplierCount < 0) {
    throw new Error('Supplier ledger API returned an invalid supplier count.');
  }
  return { ...result, supplierCount };
};

export const buildSupplierLedgerQuery = ({
  page = 0,
  size = 25,
  search = '',
  supplierKey = '',
  from = '',
  to = '',
  includePagination = true,
} = {}) => {
  const params = new URLSearchParams();
  if (includePagination) {
    params.set('page', String(page));
    params.set('size', String(size));
  }
  const normalizedSearch = String(search || '').trim();
  if (normalizedSearch) params.set('search', normalizedSearch);
  if (supplierKey && supplierKey !== 'all') params.set('supplierKey', supplierKey);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return params;
};

export const normalizeSupplierLedgerPage = (payload, expectedPage, expectedSize) => {
  const data = payload?.data?.content ? payload.data : payload;
  const pageInfo = data?.page;
  const rows = data?.content;
  const pageNumber = Number(pageInfo?.number);
  const pageSize = Number(pageInfo?.size);
  const totalElements = Number(pageInfo?.totalElements);
  const totalPages = Number(pageInfo?.totalPages);
  const expectedTotalPages = totalElements > 0 ? Math.ceil(totalElements / expectedSize) : 0;
  if (!Array.isArray(rows) || !pageInfo
    || !Number.isInteger(pageNumber) || pageNumber !== expectedPage
    || !Number.isInteger(pageSize) || pageSize !== expectedSize
    || !Number.isInteger(totalElements) || totalElements < 0
    || !Number.isInteger(totalPages) || totalPages !== expectedTotalPages
    || rows.length > expectedSize) {
    throw new Error('Supplier ledger API returned invalid pagination details.');
  }

  if (!data.summary || (expectedPage === 0 && !Array.isArray(data.supplierOptions))) {
    throw new Error('Supplier ledger API returned an unsupported response format.');
  }

  return {
    rows: rows.map(normalizeSupplierLedgerRow),
    page: { number: pageNumber, size: pageSize, totalElements, totalPages },
    summary: normalizeSummary(data.summary),
    supplierOptions: expectedPage === 0 ? data.supplierOptions.map(normalizeSupplierOption) : undefined,
  };
};

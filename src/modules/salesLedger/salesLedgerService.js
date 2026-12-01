import { API_ENDPOINTS, apiFetch } from '../../Config/api';

const isFiniteNumber = (value) => (
  value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
);

export const fetchSalesLedgerPage = async ({
  page = 0,
  size = 25,
  search = '',
  billType = '',
  paymentStatus = '',
  from = '',
  to = '',
} = {}, signal) => {
  const params = new URLSearchParams({ page: String(page), size: String(size) });
  const normalizedSearch = String(search).trim();
  if (normalizedSearch) params.set('search', normalizedSearch);
  if (billType) params.set('billType', billType);
  if (paymentStatus) params.set('paymentStatus', paymentStatus);
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const response = await apiFetch(`${API_ENDPOINTS.salesLedger}?${params}`, { signal });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.message || payload.error || `Sales ledger request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }

  const payload = await response.json();
  const pageInfo = payload?.page;
  const rows = payload?.content;
  if (!Array.isArray(rows) || !pageInfo || !payload.summary) {
    throw new Error('Sales ledger API returned an unsupported response format.');
  }

  const pageNumber = Number(pageInfo.number);
  const pageSize = Number(pageInfo.size);
  const totalElements = Number(pageInfo.totalElements);
  const totalPages = Number(pageInfo.totalPages);
  if (!Number.isInteger(pageNumber) || pageNumber !== page
    || !Number.isInteger(pageSize) || pageSize !== size
    || !Number.isInteger(totalElements) || totalElements < 0
    || !Number.isInteger(totalPages) || totalPages < 0
    || rows.length > size) {
    throw new Error('Sales ledger API returned invalid pagination details.');
  }

  const summaryFields = ['salesTotal', 'paidTotal', 'dueTotal', 'invoiceCount', 'cancelledCount'];
  if (summaryFields.some((field) => !isFiniteNumber(payload.summary[field]))
    || !Number.isInteger(Number(payload.summary.invoiceCount))
    || !Number.isInteger(Number(payload.summary.cancelledCount))) {
    throw new Error('Sales ledger API returned invalid summary data.');
  }

  const numericRowFields = ['total', 'paid', 'due'];
  if (rows.some((row) => (
    !row
    || row.id === undefined
    || row.id === null
    || !['GST', 'NON_GST'].includes(row.billType)
    || typeof row.invoiceNo !== 'string'
    || typeof row.customerName !== 'string'
    || typeof row.paymentStatus !== 'string'
    || typeof row.invoiceStatus !== 'string'
    || numericRowFields.some((field) => !isFiniteNumber(row[field]))
  ))) {
    throw new Error('Sales ledger API returned an invalid ledger row.');
  }

  return {
    rows,
    page: { number: pageNumber, size: pageSize, totalElements, totalPages },
    summary: {
      salesTotal: Number(payload.summary.salesTotal),
      paidTotal: Number(payload.summary.paidTotal),
      dueTotal: Number(payload.summary.dueTotal),
      invoiceCount: Number(payload.summary.invoiceCount),
      cancelledCount: Number(payload.summary.cancelledCount),
    },
  };
};

const unwrapList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.content)) return payload.content;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.content)) return payload.data.content;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.topSoldProducts)) return payload.topSoldProducts;
  return [];
};

export const fetchProductPerformance = async (signal) => {
  let summaryPayload = null;
  for (const endpoint of [API_ENDPOINTS.dashboardSummary, API_ENDPOINTS.dashboardLegacy]) {
    try {
      const response = await apiFetch(endpoint, { signal });
      if (!response.ok) continue;
      const payload = await response.json();
      summaryPayload = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
      break;
    } catch (error) {
      if (error.name === 'AbortError') throw error;
    }
  }

  const topSold = summaryPayload?.topSoldProducts
    ? unwrapList(summaryPayload)
    : [];

  let productsPayload = null;
  const productsResponse = await apiFetch(API_ENDPOINTS.productsWithSize(1000), { signal });
  if (productsResponse.ok) {
    productsPayload = await productsResponse.json();
  }
  const products = unwrapList(productsPayload);

  const combined = new Map();
  [...products, ...topSold].forEach((item, index) => {
    const id = item.productId ?? item.id ?? item.product_id ?? `name-${item.name ?? item.productName ?? index}`;
    const name = item.name ?? item.productName ?? 'Unnamed product';
    const sold = Number(
      item.totalQty ?? item.soldQty ?? item.unitsSold ?? item.salesCount
      ?? item.sold ?? item.purchaseCount ?? item.popularity ?? 0
    ) || 0;
    const revenue = Number(
      item.totalAmount ?? item.totalRevenue ?? item.salesValue ?? item.revenue
      ?? item.amount ?? (sold * Number(item.price ?? item.unitPrice ?? item.salePrice ?? 0))
    ) || 0;
    const unitPrice = Number(item.price ?? item.unitPrice ?? item.salePrice ?? 0) || 0;
    const unitCost = Number(
      item.costPrice ?? item.purchasePrice ?? item.buyPrice ?? item.cost ?? item.landedCost ?? 0
    ) || 0;
    const profit = unitCost > 0 ? (unitPrice - unitCost) * sold : null;

    combined.set(String(id), {
      id: String(id),
      name,
      sku: item.sku ?? item.SKU ?? '-',
      category: item.category ?? item.categoryName ?? item.group ?? item.type ?? 'General',
      sold,
      revenue,
      unitPrice,
      unitCost,
      profit,
    });
  });

  return [...combined.values()];
};

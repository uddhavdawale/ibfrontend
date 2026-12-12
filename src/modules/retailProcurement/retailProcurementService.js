import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { getApiErrorMessage } from '../../utils/pharmacyUnits.js';

const request = (url, options) => apiFetch(url, { ...options, omitTenantId: true });

export const readRetailResponse = async (response, action, notFoundMessage) => {
  const rawBody = await response.text();
  let payload = {};
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = { message: rawBody };
    }
  }
  if (!response.ok) {
    const message = payload?.message || payload?.error || payload?.data?.message;
    const fallback = response.status === 404
      ? notFoundMessage || 'Retail procurement is not available for this store.'
      : `${action} failed (${response.status})`;
    const error = new Error(getApiErrorMessage(response.status, message, fallback));
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload?.data ?? payload;
};

export const listRetailInventoryMovements = async (filters = {}) => readRetailResponse(
  await request(API_ENDPOINTS.retailInventoryMovements(filters)),
  'Stock history',
  'Stock history is unavailable for this store.',
);

const jsonRequest = (method, body, idempotencyKey) => {
  const headers = { 'Content-Type': 'application/json' };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  return { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
};

export const listRetailSuppliers = async (page = 0, size = 50) => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementSuppliersPage(page, size)),
  'Supplier list',
);

export const saveRetailSupplier = async (supplier, supplierId) => readRetailResponse(
  await request(
    supplierId
      ? API_ENDPOINTS.retailProcurementSupplierById(supplierId)
      : API_ENDPOINTS.retailProcurementBase + '/suppliers',
    jsonRequest(supplierId ? 'PUT' : 'POST', supplier),
  ),
  supplierId ? 'Supplier update' : 'Supplier create',
);

export const getRetailSupplierPayables = async (supplierId) => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementSupplierPayables(supplierId)),
  'Supplier payable',
);

export const getRetailSupplierLedger = async (supplierId, page = 0, size = 50) => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementSupplierLedger(supplierId, page, size)),
  'Supplier ledger',
);

export const listRetailPurchaseOrders = async (page = 0, size = 50, supplierId = '') => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementPurchaseOrdersPage(page, size, supplierId)),
  'Purchase order list',
);

export const getRetailPurchaseOrderNumber = async () => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementPurchaseOrderNumber),
  'Purchase order number',
);

export const getRetailSupplierInvoiceNumber = async () => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementSupplierInvoiceNumber),
  'Supplier invoice number',
);

export const getRetailPurchaseOrder = async (orderId) => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementPurchaseOrderById(orderId)),
  'Purchase order',
);

export const createRetailPurchaseOrder = async (payload) => readRetailResponse(
  await request(
    API_ENDPOINTS.retailProcurementPurchaseOrders,
    jsonRequest('POST', payload),
  ),
  'Purchase order create',
);

export const receiveRetailPurchaseOrder = async (orderId, payload, idempotencyKey) => readRetailResponse(
  await request(
    API_ENDPOINTS.retailProcurementReceipt(orderId),
    jsonRequest('POST', payload, idempotencyKey),
  ),
  'Goods receipt',
);

export const recordRetailSupplierInvoice = async (orderId, payload) => readRetailResponse(
  await request(
    API_ENDPOINTS.retailProcurementInvoice(orderId),
    jsonRequest('PUT', payload),
  ),
  'Supplier invoice',
);

export const payRetailSupplier = async (orderId, payload, idempotencyKey) => readRetailResponse(
  await request(
    API_ENDPOINTS.retailProcurementPayment(orderId),
    jsonRequest('POST', payload, idempotencyKey),
  ),
  'Supplier payment',
);

export const returnRetailPurchaseOrder = async (orderId, payload, idempotencyKey) => readRetailResponse(
  await request(
    API_ENDPOINTS.retailProcurementReturn(orderId),
    jsonRequest('POST', payload, idempotencyKey),
  ),
  'Supplier return',
);

export const cancelRetailPurchaseOrder = async (orderId) => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementCancel(orderId), { method: 'POST' }),
  'Purchase order cancellation',
);

export const searchRetailProducts = async (search = '') => readRetailResponse(
  await request(API_ENDPOINTS.retailProcurementProductsPage(search, 0, 50)),
  'Product search',
);

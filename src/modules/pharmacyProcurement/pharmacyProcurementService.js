import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { getApiErrorMessage } from '../../utils/pharmacyUnits.js';

export const readProcurementResponse = async (response, action) => {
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
    const error = new Error(getApiErrorMessage(
      response.status,
      payload?.message || payload?.error || payload?.data?.message,
      `${action} failed (${response.status})`,
    ));
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload?.data ?? payload;
};

export const listSuppliers = async (page = 0, size = 50) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementSuppliersPage(page, size));
  return readProcurementResponse(response, 'Supplier list');
};

export const saveSupplier = async (supplier, supplierId = null) => {
  const response = await apiFetch(
    supplierId ? API_ENDPOINTS.pharmacyProcurementSupplierById(supplierId) : API_ENDPOINTS.pharmacyProcurementBase + '/suppliers',
    {
      method: supplierId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(supplier),
    },
  );
  return readProcurementResponse(response, supplierId ? 'Supplier update' : 'Supplier create');
};

export const getSupplierPayables = async (supplierId) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementSupplierPayables(supplierId));
  return readProcurementResponse(response, 'Supplier payable');
};

export const listPurchaseOrders = async (page = 0, size = 50, supplierId = '') => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementPurchaseOrdersPage(page, size, supplierId));
  return readProcurementResponse(response, 'Purchase order list');
};

export const getPurchaseOrder = async (orderId) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementPurchaseOrderById(orderId));
  return readProcurementResponse(response, 'Purchase order');
};

export const createPurchaseOrder = async (payload) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementPurchaseOrders, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readProcurementResponse(response, 'Purchase order create');
};

export const receiptPurchaseOrder = async (orderId, payload, idempotencyKey) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementReceipt(orderId), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  return readProcurementResponse(response, 'Delivery receipt');
};

export const invoicePurchaseOrder = async (orderId, payload) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementInvoice(orderId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readProcurementResponse(response, 'Supplier invoice');
};

export const paymentPurchaseOrder = async (orderId, payload, idempotencyKey) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementPayment(orderId), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  return readProcurementResponse(response, 'Supplier payment');
};

export const returnPurchaseOrder = async (orderId, payload, idempotencyKey) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementReturn(orderId), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
  });
  return readProcurementResponse(response, 'Supplier return');
};

export const cancelPurchaseOrder = async (orderId) => {
  const response = await apiFetch(API_ENDPOINTS.pharmacyProcurementCancel(orderId), {
    method: 'POST',
  });
  return readProcurementResponse(response, 'Purchase order cancel');
};

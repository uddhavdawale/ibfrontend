import { API_ENDPOINTS, apiFetch } from '../../Config/api';
import { buildSupplierLedgerQuery, normalizeSupplierLedgerPage } from './supplierLedgerUtils';

const readErrorMessage = async (response, action) => {
  const text = await response.text().catch(() => '');
  let message = '';
  try {
    const payload = text ? JSON.parse(text) : {};
    message = payload.message || payload.error || payload.data?.message || '';
  } catch {
    message = text.trim();
  }
  const error = new Error(message || `${action} failed (${response.status}).`);
  error.status = response.status;
  return error;
};

export const fetchSupplierLedgerPage = async ({
  page = 0,
  size = 25,
  search = '',
  supplierKey = '',
  from = '',
  to = '',
} = {}, signal) => {
  const params = buildSupplierLedgerQuery({ page, size, search, supplierKey, from, to });
  let response;
  try {
    response = await apiFetch(`${API_ENDPOINTS.supplierLedger}?${params}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (requestError) {
    if (requestError?.name === 'AbortError') throw requestError;
    const error = new Error('Supplier ledger request could not reach the server.');
    error.networkError = true;
    throw error;
  }
  if (!response.ok) throw await readErrorMessage(response, 'Supplier ledger request');
  return normalizeSupplierLedgerPage(await response.json(), page, size);
};

export const downloadSupplierLedgerCsv = async (filters, signal) => {
  const params = buildSupplierLedgerQuery({ ...filters, includePagination: false });
  const query = params.toString();
  const endpoint = query
    ? `${API_ENDPOINTS.supplierLedgerExport}?${query}`
    : API_ENDPOINTS.supplierLedgerExport;
  let response;
  try {
    response = await apiFetch(endpoint, {
      signal,
      headers: { Accept: 'text/csv' },
    });
  } catch (requestError) {
    if (requestError?.name === 'AbortError') throw requestError;
    const error = new Error('Supplier ledger export could not reach the server.');
    error.networkError = true;
    throw error;
  }
  if (!response.ok) throw await readErrorMessage(response, 'Supplier ledger export');

  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().includes('text/csv')) {
    throw new Error('Supplier ledger export returned an unsupported file format.');
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new Error('Supplier ledger export returned an empty file.');

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = 'supplier-ledger.csv';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
};

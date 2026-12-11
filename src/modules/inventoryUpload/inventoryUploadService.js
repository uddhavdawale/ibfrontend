import { API_ENDPOINTS, apiFetch, getAccessToken, refreshAccessToken } from '../../Config/api';
import { parseInventorySheet, serializeInventoryRecordsToCsv } from './inventoryUploadParser';

export const uploadInventorySheet = async (file) => {
  if (!file) {
    throw new Error('No inventory file selected.');
  }

  const parsedRecords = await parseInventorySheet(file);
  const formData = new FormData();
  const csvUpload = new Blob([serializeInventoryRecordsToCsv(parsedRecords)], { type: 'text/csv;charset=utf-8' });
  formData.append('file', csvUpload, 'inventory-upload.csv');
  formData.append('source', 'inventory-upload');
  formData.append('records', JSON.stringify(parsedRecords));

  if (!getAccessToken()) {
    try {
      await refreshAccessToken(localStorage.getItem('username') || '');
    } catch (refreshError) {
      const reason = refreshError instanceof Error ? refreshError.message : String(refreshError);
      throw new Error(`Your session could not be refreshed (${reason}). Please sign in again, then retry the upload.`);
    }
  }

  const response = await apiFetch(API_ENDPOINTS.inventoryBulkUpload, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const responseText = await response.text().catch(() => '');
    let payload = null;
    try {
      payload = responseText ? JSON.parse(responseText) : null;
    } catch {
      // Some Spring Security failures return a plain-text or HTML error body.
    }
    const joinedErrors = Array.isArray(payload?.errors) ? payload.errors.join('\n') : '';
    const serverMessage = [payload?.message, payload?.error, joinedErrors]
      .filter(Boolean)
      .join('\n');
    const detail = serverMessage || responseText || response.statusText || 'No error details returned by the server.';
    const accessHint = response.status === 403
      ? ' The server denied access; verify the authenticated user’s tenant/role and Spring Security CSRF configuration.'
      : '';
    throw new Error(`Upload failed (${response.status}): ${detail}${accessHint}`);
  }

  const payload = await response.json().catch(() => ({}));
  return {
    records: parsedRecords,
    response: payload,
  };
};

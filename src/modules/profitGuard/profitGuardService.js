import { API_ENDPOINTS, apiFetch } from '../../Config/api.js';

const readJson = async (response) => {
  const text = await response.text();
  let payload = {};
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('The finance service returned an invalid response.');
    }
  }
  if (!response.ok) {
    throw new Error(payload.message || `Finance request failed (${response.status}).`);
  }
  return payload?.data ?? payload;
};

export const getFinanceOverview = async (from, to, signal) =>
  readJson(await apiFetch(API_ENDPOINTS.financeOverview(from, to), { signal }));

export const getFinanceExpenses = async (from, to, page = 0, size = 25, includeVoided = false, signal) =>
  readJson(await apiFetch(API_ENDPOINTS.financeExpenses(from, to, page, size, includeVoided), { signal }));

export const getFinanceProducts = async (page = 0, size = 50, signal) =>
  readJson(await apiFetch(API_ENDPOINTS.financeProducts(page, size), { signal }));

export const createFinanceExpense = async (expense) =>
  readJson(await apiFetch(API_ENDPOINTS.financeExpense, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(expense),
  }));

export const voidFinanceExpense = async (expenseId) =>
  readJson(await apiFetch(API_ENDPOINTS.financeExpenseById(expenseId), { method: 'DELETE' }));

export const setFinanceProductCost = async (productId, unitCost) =>
  readJson(await apiFetch(API_ENDPOINTS.financeProductCost(productId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ unitCost: Number(unitCost) }),
  }));

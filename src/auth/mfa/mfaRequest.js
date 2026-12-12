export const sendMfaRequest = async (endpoint, payload) => fetch(endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  cache: 'no-store',
  referrerPolicy: 'strict-origin',
  body: JSON.stringify(payload),
});

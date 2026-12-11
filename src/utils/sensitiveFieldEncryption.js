const ENCRYPTION_ALGORITHM = 'RSA-OAEP-256+A256GCM';
const SENSITIVE_FIELD_SUFFIXES = [
  'phonenumber',
  'phoneno',
  'phone',
  'mobilenumber',
  'mobileno',
  'mobile',
  'telephone',
  'gstnumber',
  'gstno',
  'gstin',
  'pannumber',
  'pan',
  'dateofbirth',
  'birthdate',
  'dob',
];

let publicKeyPromise = null;

const makeError = (message, status) => {
  const error = new Error(message);
  if (status) error.status = status;
  return error;
};

const getWebCrypto = () => {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw makeError('Secure field encryption is unavailable in this browser. Use a supported browser and try again.');
  }
  return window.crypto;
};

const validatePublicKeyEndpoint = (endpoint) => {
  const crypto = getWebCrypto();
  const requestUrl = new URL(endpoint, window.location.href);
  const isLocalDevelopmentHost = ['localhost', '127.0.0.1', '[::1]'].includes(requestUrl.hostname);
  if (requestUrl.protocol !== 'https:' && !isLocalDevelopmentHost) {
    throw makeError('Sensitive-field encryption requires an HTTPS API in cloud deployments. No request was sent.');
  }
  return crypto;
};

const isSensitiveFieldName = (name) => {
  const normalized = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_FIELD_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
};

const hasSensitiveValue = (value) => value !== null && value !== undefined && value !== '';

const isEncryptableSensitiveValue = (value) => (
  (typeof value === 'string' && value.length > 0)
  || (typeof value === 'number' && Number.isFinite(value))
);

const containsSensitiveValues = (value) => {
  if (Array.isArray(value)) return value.some(containsSensitiveValues);
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([name, nested]) => (
    (isSensitiveFieldName(name) && hasSensitiveValue(nested))
    || containsSensitiveValues(nested)
  ));
};

const pemToArrayBuffer = (pem) => {
  const encoded = String(pem)
    .replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, '');
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
};

const arrayBufferToBase64 = (value) => {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
};

const fetchPublicKey = async (endpoint) => {
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch {
    throw makeError('Unable to reach the sensitive-field encryption service. Please try again.');
  }

  if (response.status === 503) {
    throw makeError('Sensitive-field encryption is not configured on the service. Contact support before submitting.', 503);
  }
  if (!response.ok) {
    throw makeError(`Sensitive-field encryption key request failed (${response.status}). Please try again.`, response.status);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw makeError('The sensitive-field encryption service returned an invalid public key.');
  }
  const keyData = payload?.data ?? payload;
  if (keyData?.algorithm !== ENCRYPTION_ALGORITHM
    || !String(keyData?.keyId || '').trim()
    || !String(keyData?.publicKeyPem || '').trim()) {
    throw makeError('The sensitive-field encryption service returned an unsupported public key.');
  }

  try {
    const crypto = getWebCrypto();
    const publicKey = await crypto.subtle.importKey(
      'spki',
      pemToArrayBuffer(keyData.publicKeyPem),
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['encrypt'],
    );
    return { keyId: String(keyData.keyId), publicKey };
  } catch {
    throw makeError('Unable to prepare the sensitive-field encryption key. No request was sent.');
  }
};

const getPublicKey = async (endpoint, refresh = false) => {
  if (refresh || !publicKeyPromise) {
    publicKeyPromise = fetchPublicKey(endpoint);
  }
  try {
    return await publicKeyPromise;
  } catch (error) {
    publicKeyPromise = null;
    throw error;
  }
};

const encryptValue = async (value, publicKey) => {
  try {
    const crypto = getWebCrypto();
    const aesKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt'],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encryptedPayload = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      aesKey,
      new TextEncoder().encode(String(value)),
    );
    const rawAesKey = await crypto.subtle.exportKey('raw', aesKey);
    const encryptedKey = await crypto.subtle.encrypt(
      { name: 'RSA-OAEP' },
      publicKey,
      rawAesKey,
    );
    return {
      encryptedPayload: arrayBufferToBase64(encryptedPayload),
      encryptedKey: arrayBufferToBase64(encryptedKey),
      iv: arrayBufferToBase64(iv),
    };
  } catch {
    throw makeError('Unable to encrypt sensitive request fields. No request was sent.');
  }
};

const encryptNestedValues = async (value, publicKey) => {
  if (Array.isArray(value)) {
    const content = await Promise.all(value.map((item) => encryptNestedValues(item, publicKey)));
    return { value: content.map((item) => item.value), encrypted: content.some((item) => item.encrypted) };
  }
  if (!value || typeof value !== 'object') return { value, encrypted: false };

  const entries = await Promise.all(Object.entries(value).map(async ([name, nested]) => {
    if (isSensitiveFieldName(name) && hasSensitiveValue(nested)) {
      if (!isEncryptableSensitiveValue(nested)) {
        throw makeError('Sensitive request fields must be strings or finite numbers. No request was sent.');
      }
      return [name, await encryptValue(nested, publicKey), true];
    }
    const result = await encryptNestedValues(nested, publicKey);
    return [name, result.value, result.encrypted];
  }));
  return {
    value: Object.fromEntries(entries.map(([name, nested]) => [name, nested])),
    encrypted: entries.some(([, , encrypted]) => encrypted),
  };
};

export const encryptSensitiveJsonBody = async (body, publicKeyEndpoint) => {
  if (typeof body !== 'string' || body.length === 0) {
    return { body, encrypted: false, keyId: null };
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw makeError('A JSON request could not be inspected for sensitive fields. No request was sent.');
  }
  if (!containsSensitiveValues(payload)) {
    return { body, encrypted: false, keyId: null };
  }

  validatePublicKeyEndpoint(publicKeyEndpoint);
  const key = await getPublicKey(publicKeyEndpoint);
  const result = await encryptNestedValues(payload, key.publicKey);
  return { body: JSON.stringify(result.value), encrypted: result.encrypted, keyId: key.keyId };
};

const makeSafeFailureResponse = (response, message, action) => {
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  headers.set('Content-Type', 'application/json');
  headers.set('X-Sensitive-Fields-Action', action);
  return new Response(JSON.stringify({ message }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

export const handleSensitiveFieldsFailure = async (response, publicKeyEndpoint) => {
  if (response.status === 413) {
    return makeSafeFailureResponse(
      response,
      'The encrypted request exceeds the 2 MiB limit. Reduce the request data and submit again.',
      'resubmit',
    );
  }
  if (response.status !== 400) return response;

  const body = await response.clone().text();
  if (!/(decrypt|decryption|ciphertext|encrypted key|encryption key|key.?id|envelope|rsa-oaep|aes-gcm)/i.test(body)) {
    return response;
  }

  publicKeyPromise = null;
  try {
    await getPublicKey(publicKeyEndpoint, true);
  } catch {
    return makeSafeFailureResponse(
      response,
      'The server could not decrypt sensitive fields, and its encryption key could not be refreshed. Contact support; the request was not retried.',
      'refresh-failed',
    );
  }
  return makeSafeFailureResponse(
    response,
    'The server could not decrypt sensitive fields. The encryption key was refreshed; review your data and resubmit. The request was not retried.',
    'resubmit',
  );
};

export const stripSensitiveFieldsForStorage = (value) => {
  if (Array.isArray(value)) return value.map(stripSensitiveFieldsForStorage);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([name]) => !isSensitiveFieldName(name))
    .map(([name, nested]) => [name, stripSensitiveFieldsForStorage(nested)]));
};

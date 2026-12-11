import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import {
  createDecipheriv,
  generateKeyPairSync,
  privateDecrypt,
  constants,
  webcrypto,
} from 'node:crypto';
import {
  encryptSensitiveJsonBody,
  handleSensitiveFieldsFailure,
  stripSensitiveFieldsForStorage,
} from './sensitiveFieldEncryption.js';

const endpoint = '/api/crypto/sensitive-fields/public-key';
const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;
let keyFetches = 0;

const decode = (value) => Buffer.from(value, 'base64');

const decryptEnvelope = (envelope) => {
  const aesKey = privateDecrypt({
    key: privateKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: 'sha256',
  }, decode(envelope.encryptedKey));
  const encrypted = decode(envelope.encryptedPayload);
  const decipher = createDecipheriv('aes-256-gcm', aesKey, decode(envelope.iv));
  decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
  return Buffer.concat([
    decipher.update(encrypted.subarray(0, encrypted.length - 16)),
    decipher.final(),
  ]).toString('utf8');
};

before(() => {
  globalThis.window = {
    crypto: webcrypto,
    location: { href: 'http://localhost/' },
  };
  globalThis.fetch = async (url) => {
    assert.equal(url, endpoint);
    keyFetches += 1;
    return Response.json({
      algorithm: 'RSA-OAEP-256+A256GCM',
      keyId: `key-${keyFetches}`,
      publicKeyPem: publicKey,
    });
  };
});

after(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

test('encrypts protected values recursively with distinct AES keys and IVs', async () => {
  const original = {
    contactPhone: '+1 555 0100',
    customer: {
      phoneNumber: '+1 555 0101',
      note: 'keep unchanged',
      date_of_birth: '1990-01-02',
    },
    suppliers: [{ gstNo: 'GST-1', panNumber: 'PAN-1' }],
    aliases: {
      phoneNo: '5550102',
      mobile: '5550103',
      mobileNumber: '5550104',
      mobileNo: '5550105',
      telephone: '5550106',
      gstNumber: 'GST-2',
      gstin: 'GST-3',
      pan: 'PAN-2',
      birthDate: '1980-02-03',
      dob: '1970-03-04',
    },
    emptyPhone: '',
    unrelated: 5,
  };

  const result = await encryptSensitiveJsonBody(JSON.stringify(original), endpoint);
  const encrypted = JSON.parse(result.body);

  assert.equal(result.encrypted, true);
  assert.equal(result.keyId, 'key-1');
  assert.deepEqual(Object.keys(encrypted.contactPhone).sort(), ['encryptedKey', 'encryptedPayload', 'iv']);
  assert.equal(decryptEnvelope(encrypted.contactPhone), original.contactPhone);
  assert.equal(decryptEnvelope(encrypted.customer.phoneNumber), original.customer.phoneNumber);
  assert.equal(decryptEnvelope(encrypted.customer.date_of_birth), original.customer.date_of_birth);
  assert.equal(decryptEnvelope(encrypted.suppliers[0].gstNo), original.suppliers[0].gstNo);
  assert.equal(decryptEnvelope(encrypted.suppliers[0].panNumber), original.suppliers[0].panNumber);
  Object.entries(original.aliases).forEach(([field, value]) => {
    assert.equal(decryptEnvelope(encrypted.aliases[field]), value);
    assert.equal(decode(encrypted.aliases[field].iv).length, 12);
  });
  assert.notEqual(encrypted.contactPhone.iv, encrypted.customer.phoneNumber.iv);
  assert.notEqual(encrypted.contactPhone.encryptedKey, encrypted.customer.phoneNumber.encryptedKey);
  assert.equal(encrypted.emptyPhone, '');
  assert.equal(encrypted.unrelated, original.unrelated);
  assert.equal(encrypted.customer.note, original.customer.note);
  assert.equal(keyFetches, 1);
});

test('refreshes the public key after decrypt errors without retrying a request', async () => {
  const response = new Response(JSON.stringify({ message: 'Failed to decrypt ciphertext' }), { status: 400 });
  const processed = await handleSensitiveFieldsFailure(response, endpoint);

  assert.equal(processed.status, 400);
  assert.match((await processed.json()).message, /resubmit/i);
  assert.equal(processed.headers.get('X-Sensitive-Fields-Action'), 'resubmit');
  assert.equal(keyFetches, 2);

  const validationResponse = new Response(JSON.stringify({ message: 'Invalid phone format' }), { status: 400 });
  assert.equal(await handleSensitiveFieldsFailure(validationResponse, endpoint), validationResponse);

  const oversized = await handleSensitiveFieldsFailure(
    new Response('', { status: 413 }),
    endpoint,
  );
  assert.match((await oversized.json()).message, /2 MiB/);
});

test('rejects non-scalar sensitive fields instead of sending them in plaintext', async () => {
  await assert.rejects(
    encryptSensitiveJsonBody(JSON.stringify({ phone: true }), endpoint),
    /must be strings or finite numbers/,
  );
});

test('rejects a non-HTTPS cloud API base before using a cached key', async () => {
  const previousLocation = window.location.href;
  window.location.href = 'https://app.example/';
  await assert.rejects(
    encryptSensitiveJsonBody(JSON.stringify({ phone: '5550100' }), 'http://api.example/crypto/key'),
    /requires an HTTPS API/,
  );
  window.location.href = previousLocation;
});

test('removes sensitive fields recursively before browser storage', () => {
  assert.deepEqual(stripSensitiveFieldsForStorage({
    name: 'Owner',
    phone: '5550100',
    nested: [{ gstin: 'GST-1', city: 'Pune' }],
  }), {
    name: 'Owner',
    nested: [{ city: 'Pune' }],
  });
});

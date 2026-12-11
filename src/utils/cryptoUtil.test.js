import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  webcrypto,
} from 'node:crypto';
import { deriveLoginKeyId } from './cryptoUtil.js';

test('derives the URL-safe SHA-256 fingerprint used as the login key ID', async () => {
  const originalWindow = globalThis.window;
  globalThis.window = { crypto: webcrypto };

  try {
    const { publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const publicKeyDer = createPublicKey(publicKey).export({ type: 'spki', format: 'der' });
    const expectedKeyId = createHash('sha256').update(publicKeyDer).digest('base64url');

    assert.equal(await deriveLoginKeyId(publicKey), expectedKeyId);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  }
});

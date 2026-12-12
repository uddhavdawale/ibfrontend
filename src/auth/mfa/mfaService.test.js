import assert from 'node:assert/strict';
import test from 'node:test';
import { sendMfaRequest } from './mfaRequest.js';

test('MFA requests send only the trusted page origin as Referer', async () => {
  const originalFetch = globalThis.fetch;
  let requestOptions;
  globalThis.fetch = async (_url, options) => {
    requestOptions = options;
    return new Response(JSON.stringify({ success: true }), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await sendMfaRequest('/api/mfa/send', { challengeId: 'challenge-123' });

    assert.equal(requestOptions.referrerPolicy, 'strict-origin');
    assert.equal(requestOptions.credentials, 'include');
    assert.equal(requestOptions.cache, 'no-store');
    assert.deepEqual(JSON.parse(requestOptions.body), { challengeId: 'challenge-123' });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

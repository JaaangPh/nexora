import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../config/config.js';
import { verifyTurnstileToken } from './turnstile.js';

async function verifyWithCapturedSecret(): Promise<string | null> {
  let submittedSecret: string | null = null;
  globalThis.fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.ok(init?.body instanceof URLSearchParams);
    submittedSecret = init.body.get('secret');
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const result = await verifyTurnstileToken('test-token');
  assert.equal(result.success, true);
  return submittedSecret;
}

test('uses the Cloudflare test secret in development', async (t) => {
  const originalNodeEnv = config.nodeEnv;
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    config.nodeEnv = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = originalSecret;
    globalThis.fetch = originalFetch;
  });

  config.nodeEnv = 'development';
  process.env.TURNSTILE_SECRET_KEY = 'production-secret';

  assert.equal(await verifyWithCapturedSecret(), '1x0000000000000000000000000000000AA');
});

test('uses the configured secret outside development', async (t) => {
  const originalNodeEnv = config.nodeEnv;
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    config.nodeEnv = originalNodeEnv;
    if (originalSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = originalSecret;
    globalThis.fetch = originalFetch;
  });

  config.nodeEnv = 'production';
  process.env.TURNSTILE_SECRET_KEY = 'configured-production-secret';

  assert.equal(await verifyWithCapturedSecret(), 'configured-production-secret');
});

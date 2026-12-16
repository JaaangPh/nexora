import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTurboPaySignature,
  createTurboPayPayout,
  getTurboPayPayoutBankCode,
  getTurboPayPayoutConfig,
  TurboPayPayoutConfigError,
  TurboPayPayoutRejectedError,
  verifyTurboPaySignature,
} from './turbopay.js';
import { isTurboPayCallbackIpAllowed } from '../middleware/turboPayCallbackIp.js';
import {
  isTurboPayPayoutBankCode,
  TURBOPAY_PAYOUT_BANKS,
} from '../../shared/turbopayBanks.js';

const payoutEnvironmentKeys = [
  'TURBOPAY_ENABLED',
  'TURBOPAY_API_URL',
  'TURBOPAY_MERCHANT_ID',
  'TURBOPAY_MERCHANT_KEY',
  'TURBOPAY_WITHDRAWAL_CALLBACK_URL',
] as const;

function withPayoutEnvironment(values: Record<(typeof payoutEnvironmentKeys)[number], string | undefined>, run: () => void): void {
  const originalValues = new Map(payoutEnvironmentKeys.map((key) => [key, process.env[key]]));
  try {
    for (const key of payoutEnvironmentKeys) {
      const value = values[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const key of payoutEnvironmentKeys) {
      const value = originalValues.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('maps supported payout providers to TurboPay bank codes', () => {
  assert.equal(getTurboPayPayoutBankCode('gcash'), 'gcash');
  assert.equal(getTurboPayPayoutBankCode('maya'), 'PMP');
  assert.equal(getTurboPayPayoutBankCode('gotyme'), 'GOT');
  assert.equal(getTurboPayPayoutBankCode('bpi'), 'bpi');
  assert.equal(getTurboPayPayoutBankCode('ALIPAY'), 'ALIPAY');
  assert.equal(getTurboPayPayoutBankCode('unknown'), null);
});

test('validates every bank code in the shared payout directory', () => {
  assert.equal(TURBOPAY_PAYOUT_BANKS.length, 89);
  for (const bank of TURBOPAY_PAYOUT_BANKS) {
    assert.equal(isTurboPayPayoutBankCode(bank.code), true, bank.name);
  }
  assert.equal(isTurboPayPayoutBankCode('not-a-bank'), false);
});

test('creates the documented HMAC-SHA256 request signature', () => {
  assert.equal(
    createTurboPaySignature(
      { k1: 123, k3: 456, k2: 'abc' },
      'I9h4luCVUiKKcZm9al1ZupANHHbNj3HG',
    ),
    'c0ba5c1fbac386607b2da3909c31086eb7bce92de2656f01b8646c7d5217a218',
  );
});

test('verifies HMAC and legacy MD5 callbacks while excluding unsigned callback fields', () => {
  const callbackFields = {
    k1: 123,
    k3: 456,
    k2: 'abc',
    signature: 'provider-signature-metadata',
    ip: '203.0.113.10',
    remark: 'unsigned provider remark',
  };

  assert.equal(
    verifyTurboPaySignature({
      ...callbackFields,
      sign: 'c0ba5c1fbac386607b2da3909c31086eb7bce92de2656f01b8646c7d5217a218',
    }, 'I9h4luCVUiKKcZm9al1ZupANHHbNj3HG'),
    true,
  );
  assert.equal(
    verifyTurboPaySignature({
      ...callbackFields,
      sign: 'f5a61a8f2487ff03e3ae85bb7174daef',
    }, 'I9h4luCVUiKKcZm9al1ZupANHHbNj3HG'),
    true,
  );
  assert.equal(verifyTurboPaySignature({ ...callbackFields, sign: 'invalid' }, 'test-key'), false);
});

test('restricts TurboPay callbacks to the configured source IP', () => {
  assert.equal(isTurboPayCallbackIpAllowed('34.143.182.198', '34.143.182.198'), true);
  assert.equal(isTurboPayCallbackIpAllowed('::ffff:34.143.182.198', '34.143.182.198'), true);
  assert.equal(isTurboPayCallbackIpAllowed('34.143.182.199', '34.143.182.198'), false);
  assert.equal(isTurboPayCallbackIpAllowed(undefined, '34.143.182.198'), false);
  assert.equal(isTurboPayCallbackIpAllowed('34.143.182.198', undefined), false);
});

test('retains TurboPay rejection status and message for admin diagnostics', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ status: '0', message: 'IP not found in allowed IPs (ref: ab12cd34)' }),
    { status: 403, headers: { 'Content-Type': 'application/json' } },
  );

  try {
    await assert.rejects(
      createTurboPayPayout('https://admin.turbopay.ph', { merchant: 'M100001' }),
      (error: unknown) => {
        assert.ok(error instanceof TurboPayPayoutRejectedError);
        assert.equal(error.httpStatus, 403);
        assert.equal(error.providerStatus, '0');
        assert.match(error.message, /IP not found in allowed IPs/);
        assert.match(error.message, /ab12cd34/);
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reports missing payout environment settings without exposing credentials', () => {
  withPayoutEnvironment({
    TURBOPAY_ENABLED: 'false',
    TURBOPAY_API_URL: undefined,
    TURBOPAY_MERCHANT_ID: undefined,
    TURBOPAY_MERCHANT_KEY: undefined,
    TURBOPAY_WITHDRAWAL_CALLBACK_URL: undefined,
  }, () => {
    assert.throws(
      () => getTurboPayPayoutConfig(),
      (error: unknown) => {
        assert.ok(error instanceof TurboPayPayoutConfigError);
        assert.match(error.message, /TURBOPAY_ENABLED=true/);
        assert.match(error.message, /TURBOPAY_MERCHANT_ID/);
        assert.match(error.message, /TURBOPAY_WITHDRAWAL_CALLBACK_URL/);
        assert.doesNotMatch(error.message, /secret|key=/i);
        return true;
      },
    );
  });
});

test('loads a valid payout configuration from the backend environment', () => {
  withPayoutEnvironment({
    TURBOPAY_ENABLED: 'true',
    TURBOPAY_API_URL: 'https://admin.turbopay.ph',
    TURBOPAY_MERCHANT_ID: 'merchant-test',
    TURBOPAY_MERCHANT_KEY: 'secret-test',
    TURBOPAY_WITHDRAWAL_CALLBACK_URL: 'https://api.example.com/api/payments/turbopay/withdrawal-callback',
  }, () => {
    assert.deepEqual(getTurboPayPayoutConfig(), {
      apiUrl: 'https://admin.turbopay.ph',
      merchantId: 'merchant-test',
      merchantKey: 'secret-test',
      callbackUrl: 'https://api.example.com/api/payments/turbopay/withdrawal-callback',
    });
  });
});

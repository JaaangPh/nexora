import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isTurboPayPayoutBankCode, TurboPayPayoutBankCode } from '../../shared/turbopayBanks.js';

export type TurboPayPayload = Record<string, string | number>;

export interface TurboPayConfig {
  apiUrl: string;
  merchantId: string;
  merchantKey: string;
  callbackUrl: string;
  returnUrl: string;
}

export interface TurboPayPayoutConfig {
  apiUrl: string;
  merchantId: string;
  merchantKey: string;
  callbackUrl: string;
}

export class TurboPayPayoutConfigError extends Error {}

export function getTurboPayPayoutBankCode(provider: string): TurboPayPayoutBankCode | null {
  switch (provider) {
    case 'maya': return 'PMP';
    case 'gotyme': return 'GOT';
    default: return isTurboPayPayoutBankCode(provider) ? provider : null;
  }
}

export function getTurboPayCredentials(): Pick<TurboPayConfig, 'merchantId' | 'merchantKey'> {
  const merchantId = process.env.TURBOPAY_MERCHANT_ID;
  const merchantKey = process.env.TURBOPAY_MERCHANT_KEY;

  if (!merchantId || !merchantKey) {
    throw new Error('Merchant credentials are not configured.');
  }
  return { merchantId, merchantKey };
}

export function getTurboPayConfig(): TurboPayConfig {
  const { merchantId, merchantKey } = getTurboPayCredentials();
  const apiUrl = process.env.TURBOPAY_API_URL;
  const callbackUrl = process.env.TURBOPAY_CALLBACK_URL;
  const returnUrl = process.env.TURBOPAY_RETURN_URL;

  if (process.env.TURBOPAY_ENABLED !== 'true') {
    throw new Error('Merchant deposits are disabled.');
  }
  if (!apiUrl || !callbackUrl || !returnUrl) {
    throw new Error('Merchant API, callback, and return URLs are not configured.');
  }

  let parsedApiUrl: URL;
  let parsedCallbackUrl: URL;
  let parsedReturnUrl: URL;
  try {
    parsedApiUrl = new URL(apiUrl);
    parsedCallbackUrl = new URL(callbackUrl);
    parsedReturnUrl = new URL(returnUrl);
  } catch {
    throw new Error('Merchant API, callback, and return URLs must be valid absolute URLs.');
  }

  if (
    parsedApiUrl.protocol !== 'https:' ||
    parsedApiUrl.hostname !== 'admin.turbopay.ph' ||
    parsedCallbackUrl.protocol !== 'https:' ||
    parsedReturnUrl.protocol !== 'https:'
  ) {
    throw new Error('Merchant API must use the official HTTPS host; callback and return URLs must use HTTPS.');
  }

  return {
    apiUrl: parsedApiUrl.origin,
    merchantId,
    merchantKey,
    callbackUrl: parsedCallbackUrl.toString(),
    returnUrl: parsedReturnUrl.toString(),
  };
}

export function getTurboPayPayoutConfig(): TurboPayPayoutConfig {
  const missingSettings = [
    process.env.TURBOPAY_ENABLED === 'true' ? null : 'TURBOPAY_ENABLED=true',
    process.env.TURBOPAY_API_URL ? null : 'TURBOPAY_API_URL',
    process.env.TURBOPAY_MERCHANT_ID ? null : 'TURBOPAY_MERCHANT_ID',
    process.env.TURBOPAY_MERCHANT_KEY ? null : 'TURBOPAY_MERCHANT_KEY',
    process.env.TURBOPAY_WITHDRAWAL_CALLBACK_URL ? null : 'TURBOPAY_WITHDRAWAL_CALLBACK_URL',
  ].filter((setting): setting is string => setting !== null);

  if (missingSettings.length > 0) {
    throw new TurboPayPayoutConfigError(
      `Merchant payouts are not configured. Set ${missingSettings.join(', ')} in the backend environment and restart the server.`
    );
  }

  const { merchantId, merchantKey } = getTurboPayCredentials();
  const apiUrl = process.env.TURBOPAY_API_URL;
  const callbackUrl = process.env.TURBOPAY_WITHDRAWAL_CALLBACK_URL;

  if (!apiUrl || !callbackUrl) throw new TurboPayPayoutConfigError('Merchant payout configuration is incomplete.');

  let parsedApiUrl: URL;
  let parsedCallbackUrl: URL;
  try {
    parsedApiUrl = new URL(apiUrl);
    parsedCallbackUrl = new URL(callbackUrl);
  } catch {
    throw new TurboPayPayoutConfigError('TURBOPAY_API_URL and TURBOPAY_WITHDRAWAL_CALLBACK_URL must be valid absolute URLs.');
  }

  if (
    parsedApiUrl.protocol !== 'https:' ||
    parsedApiUrl.hostname !== 'admin.turbopay.ph' ||
    parsedCallbackUrl.protocol !== 'https:'
  ) {
    throw new TurboPayPayoutConfigError(
      'TURBOPAY_API_URL must use https://admin.turbopay.ph and TURBOPAY_WITHDRAWAL_CALLBACK_URL must use HTTPS.'
    );
  }

  return {
    apiUrl: parsedApiUrl.origin,
    merchantId,
    merchantKey,
    callbackUrl: parsedCallbackUrl.toString(),
  };
}

export class TurboPayTransferRejectedError extends Error {}
export class TurboPayPayoutRejectedError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly providerStatus: string,
    providerMessage: string | undefined,
  ) {
    const safeMessage = providerMessage
      ?.replace(/[\u0000-\u001f\u007f]/g, ' ')
      .slice(0, 300)
      .trim();
    super(
      safeMessage
        ? `Merchant rejected the payout (HTTP ${httpStatus}, status ${providerStatus}): ${safeMessage}`
        : `Merchant rejected the payout (HTTP ${httpStatus}, status ${providerStatus}).`,
    );
  }
}

function canonicalizePayload(payload: TurboPayPayload, excludedKeys: ReadonlySet<string>): string {
  return Object.keys(payload)
    .filter((key) => !excludedKeys.has(key))
    .sort()
    .map((key) => `${key}=${String(payload[key])}`)
    .join('&');
}

export function createTurboPaySignature(payload: TurboPayPayload, merchantKey: string): string {
  const canonicalPayload = canonicalizePayload(payload, new Set(['sign']));

  return createHmac('sha256', merchantKey)
    .update(canonicalPayload, 'utf8')
    .digest('hex');
}

function createTurboPayMd5Signature(
  payload: TurboPayPayload,
  merchantKey: string,
  excludedKeys: ReadonlySet<string>,
): string {
  const canonicalPayload = canonicalizePayload(payload, excludedKeys);

  return createHash('md5')
    .update(`${canonicalPayload}&key=${merchantKey}`, 'utf8')
    .digest('hex');
}

export function verifyTurboPaySignature(payload: TurboPayPayload, merchantKey: string): boolean {
  const suppliedSignature = payload.sign;
  if (
    typeof suppliedSignature !== 'string' ||
    !(/^[a-fA-F0-9]{64}$/.test(suppliedSignature) || /^[a-fA-F0-9]{32}$/.test(suppliedSignature))
  ) {
    return false;
  }

  const isHmac = suppliedSignature.length === 64;
  const expectedSignature = isHmac
    ? createHmac('sha256', merchantKey)
      .update(canonicalizePayload(payload, new Set(['sign', 'signature', 'ip', 'remark'])), 'utf8')
      .digest('hex')
    : createTurboPayMd5Signature(payload, merchantKey, new Set(['sign', 'signature', 'ip', 'remark']));
  const expected = Buffer.from(expectedSignature, 'hex');
  const supplied = Buffer.from(suppliedSignature, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function createTurboPayTransfer(
  apiUrl: string,
  payload: TurboPayPayload
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(`${apiUrl}/api/transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const result: unknown = await response.json().catch((): null => null);
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw new Error('Merchant returned an invalid response.');
    }

    const data = result as Record<string, unknown>;
    if (!response.ok || String(data.status) !== '1') {
      throw new TurboPayTransferRejectedError('Merchant rejected this payment request.');
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function createTurboPayPayout(
  apiUrl: string,
  payload: TurboPayPayload
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(`${apiUrl}/api/daifu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const result: unknown = await response.json().catch((): null => null);
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw new Error('Merchant returned an invalid payout response.');
    }

    const data = result as Record<string, unknown>;
    if (!response.ok || String(data.status) !== '1') {
      throw new TurboPayPayoutRejectedError(
        response.status,
        String(data.status ?? 'unknown'),
        typeof data.message === 'string' ? data.message : undefined,
      );
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

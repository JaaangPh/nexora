# Merchant API

Provider

Merchant API

This wiki documents the merchant-facing endpoints exposed by the Merchant API for this provider. Every example uses the provider Back Office domain as the base URL: `https://admin.turbopay.ph`.

## 1 Overview

The Merchant API is a payment processing API. Each provider is served from its own Back Office domain, and all merchant requests for this provider are sent to `https://admin.turbopay.ph`. The API exposes 5 merchant endpoints plus two platform-to-merchant callback notifications.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/transfer` | POST | Create a deposit (collect funds from a payer). |
| `/api/query` | POST | Query the status of an order by order_id. |
| `/api/daifu` | POST | Create a withdrawal / payout (single). |
| `/api/me` | POST | Get the merchant's available and pending balance. |
| `/api/usdt/rates` | POST | Get the current USDT deposit and settlement conversion rates. |
| Deposit callback | POST | Notifies the merchant of a deposit result. |
| Withdrawal callback | POST | Notifies the merchant of a withdrawal result. |

> All 5 endpoints are **POST** only and have no dynamic path segments. All accept a JSON or URL-encoded form body.

## 2 Authentication

#### Request Signatures

Every API request must include a `sign` parameter in the payload. We accept two algorithms over the same fields, with the same `merchant_key`: **HMAC-SHA256** (recommended) and **MD5** (legacy). There is no setting to change — we tell them apart by length: 64 hexadecimal characters is HMAC-SHA256, 32 is MD5. Already integrated with MD5? See [Migrating from MD5 to HMAC-SHA256](#migrating).

#### HMAC-SHA256 (recommended)

1. Ensure that your payload does **not** include the `sign` key.
2. Create a string by sorting all remaining keys in **ASCII ascending order** and concatenating each `key=value` pair with `&`.
3. Do **not** append `&key=`. The string ends at the last `key=value` pair.
4. Compute **HMAC-SHA256** of the string using your `merchant_key` as the HMAC key, and set the lowercase hexadecimal result (64 characters) as your `sign` value.

#### MD5 (legacy)

1. Ensure that your JSON payload does **not** include the `sign` key.
2. Create a string by sorting all remaining keys in **ASCII ascending order** and concatenating each `key=value` pair with `&`.
3. Concatenate the string with `&key=merchant_key` (request your `merchant_key` from our staff).
4. Apply the **MD5** algorithm to the concatenated string and set the resulting hash as your `sign` value.

#### Example

Both algorithms below sign this payload with this merchant key:

```text
example payload
{
  k1: 123,
  k3: 456,
  k2: "abc",
}

example merchant key
I9h4luCVUiKKcZm9al1ZupANHHbNj3HG
```

**HMAC-SHA256** — the string to sign is the sorted pairs only, ending at the last field:

```text
k1=123&k2=abc&k3=456
```

HMAC-SHA256 of that string, keyed with the merchant key, is the signature (64 characters):

```text
c0ba5c1fbac386607b2da3909c31086eb7bce92de2656f01b8646c7d5217a218
```

**MD5** — the string to sign ends with `&key=` and the merchant key:

```text
k1=123&k2=abc&k3=456&key=I9h4luCVUiKKcZm9al1ZupANHHbNj3HG
```

Applying MD5 to that string produces the signature (32 characters):

```text
f5a61a8f2487ff03e3ae85bb7174daef
```

> HMAC does not append `&key=`. Your key goes only into the HMAC function. Appending it anyway is the most common reason an HMAC-SHA256 signature is rejected.

Submit the request together with the `sign` key-value. With HMAC-SHA256:

```json
{
  "k1": 123,
  "k3": 456,
  "k2": "abc",
  "sign": "c0ba5c1fbac386607b2da3909c31086eb7bce92de2656f01b8646c7d5217a218"
}
```

Or, with MD5:

```json
{
  "k1": 123,
  "k3": 456,
  "k2": "abc",
  "sign": "f5a61a8f2487ff03e3ae85bb7174daef"
}
```

> Both signatures are lowercase hexadecimal. Keep your `merchant_key` secret — never expose it in client-side code. Callbacks are signed with the algorithm you used to create the order; see [Callbacks](#endpoint-callbacks).

## 3 Migrating from MD5 to HMAC-SHA256

Your `merchant_key`, endpoints, fields and URLs stay the same — only the way you compute `sign` changes. We accept both algorithms side by side, so you can migrate one service at a time.

#### Steps

1. **Update your callback handler to accept both algorithms first.** A 64-character `sign` is HMAC-SHA256 and a 32-character one is MD5; the `X-Sign-Type` header (`HMAC-SHA256` or `MD5`) names it too. Deploy this before step 2.
2. **Switch request signing to HMAC-SHA256.** No other field, URL or key changes.
3. **Callbacks follow the order.** Callbacks for orders you create with HMAC-SHA256 arrive HMAC-signed. Orders created with MD5 keep MD5 callbacks, including resends — so expect both kinds while older orders finish.
4. **You can switch back any time** by sending MD5 signatures again. Nothing needs to change on our side.

> MD5 will be retired later. We will give notice before that happens; there is no date yet.

#### Code samples

Each sample signs requests with HMAC-SHA256 (excluding only `sign`), keeps an MD5 function for legacy use, and verifies callbacks of either kind. When verifying a callback, exclude `sign`, `signature`, `ip`, and `remark`. All of them reproduce the example in [Authentication](#authentication).

**Node.js**

```javascript
const crypto = require("crypto");

// Requests drop only "sign". Callbacks also drop "signature", "ip", and "remark".
const REQUEST_UNSIGNED_KEYS = ["sign"];
const CALLBACK_UNSIGNED_KEYS = ["sign", "signature", "ip", "remark"];

// Sorted key=value pairs joined with "&", skipping unsignedKeys.
function signString(params, unsignedKeys) {
  const skip = new Set(unsignedKeys);
  return Object.keys(params)
    .filter((k) => !skip.has(k))
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
}

// HMAC-SHA256: the key goes into the HMAC only, never into the string.
function signHmac(params, merchantKey, unsignedKeys = REQUEST_UNSIGNED_KEYS) {
  return crypto
    .createHmac("sha256", merchantKey)
    .update(signString(params, unsignedKeys))
    .digest("hex");
}

// MD5 (legacy): the string ends with &key=<merchant_key>.
function signMd5(params, merchantKey, unsignedKeys = REQUEST_UNSIGNED_KEYS) {
  return crypto
    .createHash("md5")
    .update(`${signString(params, unsignedKeys)}&key=${merchantKey}`)
    .digest("hex");
}

// Callbacks: accept both. Drop sign, signature, ip, and remark, then compare.
function verifyCallback(fields, merchantKey) {
  const received = String(fields.sign ?? "").toLowerCase();
  const expected =
    received.length === 64
      ? signHmac(fields, merchantKey, CALLBACK_UNSIGNED_KEYS)
      : signMd5(fields, merchantKey, CALLBACK_UNSIGNED_KEYS);
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}
```

**PHP**

```php
<?php
// Requests drop only "sign". Callbacks also drop "signature", "ip", and "remark".
const REQUEST_UNSIGNED_KEYS = ['sign'];
const CALLBACK_UNSIGNED_KEYS = ['sign', 'signature', 'ip', 'remark'];

// Sorted key=value pairs joined with "&".
// Do not use http_build_query(): it URL-encodes the values.
function sign_string(array $params, array $unsignedKeys): string {
    foreach ($unsignedKeys as $key) {
        unset($params[$key]);
    }
    ksort($params, SORT_STRING);
    $pairs = [];
    foreach ($params as $k => $v) {
        $pairs[] = $k . '=' . $v;
    }
    return implode('&', $pairs);
}

// HMAC-SHA256: the key goes into the HMAC only, never into the string.
function sign_hmac(array $params, string $merchantKey, array $unsignedKeys = REQUEST_UNSIGNED_KEYS): string {
    return hash_hmac('sha256', sign_string($params, $unsignedKeys), $merchantKey);
}

// MD5 (legacy): the string ends with &key=<merchant_key>.
function sign_md5(array $params, string $merchantKey, array $unsignedKeys = REQUEST_UNSIGNED_KEYS): string {
    return md5(sign_string($params, $unsignedKeys) . '&key=' . $merchantKey);
}

// Callbacks: accept both. Drop sign, signature, ip, and remark, then compare.
function verify_callback(array $fields, string $merchantKey): bool {
    $received = strtolower((string) ($fields['sign'] ?? ''));
    $expected = strlen($received) === 64
        ? sign_hmac($fields, $merchantKey, CALLBACK_UNSIGNED_KEYS)
        : sign_md5($fields, $merchantKey, CALLBACK_UNSIGNED_KEYS);
    return hash_equals($expected, $received);
}
```

**Python**

```python
import hashlib
import hmac

# Requests drop only "sign". Callbacks also drop "signature", "ip", and "remark".
REQUEST_UNSIGNED_KEYS = ("sign",)
CALLBACK_UNSIGNED_KEYS = ("sign", "signature", "ip", "remark")

# Sorted key=value pairs joined with "&", skipping unsigned_keys.
def sign_string(params, unsigned_keys):
    skip = set(unsigned_keys)
    return "&".join(f"{k}={params[k]}" for k in sorted(params) if k not in skip)

# HMAC-SHA256: the key goes into the HMAC only, never into the string.
def sign_hmac(params, merchant_key, unsigned_keys=REQUEST_UNSIGNED_KEYS):
    return hmac.new(
        merchant_key.encode(),
        sign_string(params, unsigned_keys).encode(),
        hashlib.sha256,
    ).hexdigest()

# MD5 (legacy): the string ends with &key=<merchant_key>.
def sign_md5(params, merchant_key, unsigned_keys=REQUEST_UNSIGNED_KEYS):
    message = f"{sign_string(params, unsigned_keys)}&key={merchant_key}"
    return hashlib.md5(message.encode()).hexdigest()

# Callbacks: accept both. Drop sign, signature, ip, and remark, then compare.
def verify_callback(fields, merchant_key):
    received = str(fields.get("sign", "")).lower()
    expected = (
        sign_hmac(fields, merchant_key, CALLBACK_UNSIGNED_KEYS)
        if len(received) == 64
        else sign_md5(fields, merchant_key, CALLBACK_UNSIGNED_KEYS)
    )
    return hmac.compare_digest(expected, received)
```

**Java**

```java
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

public final class MerchantSignature {
  // Requests drop only "sign". Callbacks also drop "signature", "ip", and "remark".
  static final List<String> REQUEST_UNSIGNED_KEYS = List.of("sign");
  static final List<String> CALLBACK_UNSIGNED_KEYS =
      List.of("sign", "signature", "ip", "remark");

  // Sorted key=value pairs joined with "&", skipping unsignedKeys.
  static String signString(Map<String, String> params, List<String> unsignedKeys) {
    return new TreeMap<>(params).entrySet().stream()
        .filter(e -> !unsignedKeys.contains(e.getKey()))
        .map(e -> e.getKey() + "=" + e.getValue())
        .collect(Collectors.joining("&"));
  }

  // HMAC-SHA256: the key goes into the HMAC only, never into the string.
  static String signHmac(Map<String, String> params, String merchantKey) throws Exception {
    return signHmac(params, merchantKey, REQUEST_UNSIGNED_KEYS);
  }

  static String signHmac(
      Map<String, String> params, String merchantKey, List<String> unsignedKeys) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(merchantKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return hex(mac.doFinal(signString(params, unsignedKeys).getBytes(StandardCharsets.UTF_8)));
  }

  // MD5 (legacy): the string ends with &key=<merchant_key>.
  static String signMd5(Map<String, String> params, String merchantKey) throws Exception {
    return signMd5(params, merchantKey, REQUEST_UNSIGNED_KEYS);
  }

  static String signMd5(
      Map<String, String> params, String merchantKey, List<String> unsignedKeys) throws Exception {
    MessageDigest md5 = MessageDigest.getInstance("MD5");
    String s = signString(params, unsignedKeys) + "&key=" + merchantKey;
    return hex(md5.digest(s.getBytes(StandardCharsets.UTF_8)));
  }

  // Callbacks: accept both. Drop sign, signature, ip, and remark, then compare.
  static boolean verifyCallback(Map<String, String> fields, String merchantKey) throws Exception {
    String received = fields.getOrDefault("sign", "").toLowerCase(Locale.ROOT);
    String expected = received.length() == 64
        ? signHmac(fields, merchantKey, CALLBACK_UNSIGNED_KEYS)
        : signMd5(fields, merchantKey, CALLBACK_UNSIGNED_KEYS);
    return MessageDigest.isEqual(
        expected.getBytes(StandardCharsets.UTF_8),
        received.getBytes(StandardCharsets.UTF_8));
  }

  private static String hex(byte[] bytes) {
    StringBuilder sb = new StringBuilder();
    for (byte b : bytes) sb.append(String.format("%02x", b));
    return sb.toString();
  }
}
```

## 4 Merchant API Details

| Detail | Value |
| --- | --- |
| Base URL | `https://admin.turbopay.ph` |

Full endpoint pattern:

```http
POST https://admin.turbopay.ph/api/transfer
POST https://admin.turbopay.ph/api/query
POST https://admin.turbopay.ph/api/daifu
POST https://admin.turbopay.ph/api/me
POST https://admin.turbopay.ph/api/usdt/rates
```

## 5 API Endpoints

### POST https://admin.turbopay.ph/api/transfer

#### Create Deposit

Initiates a deposit transaction through the payment gateway and returns a redirect / QR URL the payer can use to pay.

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `merchant` | string | Yes | Unique merchant number assigned at contract time. |
| `payment_type` | string \| number | Yes | Payment type — one of "1"–"12". Communicate with Turbopay for the payment types available to you. |
| `amount` | number \| string | Yes | Deposit amount. |
| `order_id` | string | Yes | Merchant's order number (must be unique). |
| `bank_code` | string | Yes | Bank / e-wallet code for the deposit channel — one of gcash, PMP, GOT, usdt-trc20, qrph (see [Deposit Bank Codes](#bank-codes-deposit)). |
| `callback_url` | string | Yes | URL notified when the deposit result is known. |
| `return_url` | string | Yes | Redirect address after a successful direct-channel payment. |
| `sign` | string | Yes | MD5 or HMAC-SHA256 signature (see Authentication). |

> When `bank_code` is `usdt-trc20`, the minimum deposit **amount** is **800**.

#### Success response — 200 OK

| Field | Type | Description |
| --- | --- | --- |
| `status` | string | "1" (success). |
| `message` | string | "Transfer initiated successfully". |
| `amount` | number | Echoed deposit amount. |
| `order_id` | string | Echoed merchant order id. |
| `redirect_url` | string | Gateway payment URL (or ""). |
| `qrcode_url` | string | QR code URL (or ""). |
| `gcash_qr_url` | string | GCash QR URL (or ""). |
| `remark` | string \| null | Gateway remark (or null). |

**Error response** — same shape with `status: "0"`, a `message`, and the HTTP status taken from the normalized error (defaults to `500`).

### POST https://admin.turbopay.ph/api/query

#### Query Order

Returns the current status of an order, looked up by the merchant's `order_id`.

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `merchant` | string | Yes | Unique merchant number. |
| `order_id` | string | Yes | Merchant order number to look up. |
| `sign` | string | Yes | MD5 or HMAC-SHA256 signature (see Authentication). |

#### Success response — 200 OK

| Field | Type | Description |
| --- | --- | --- |
| `status` | string | Order status code — see the table below. |
| `message` | string | Human-readable status (see the table below). |
| `order_id` | string | The transaction's merchant order number. |
| `amount` | number | Transaction amount (0 if absent). |

#### Status codes

| status | Transaction status | message |
| --- | --- | --- |
| `1` | `PENDING` | "Transaction is waiting to be processed" |
| `3` | `FAILED` | "Transaction failed" |
| `5` | `SUCCESS` | "Transaction completed successfully" |
| `0` | (any other) | "Transaction status unknown" |

> `status` reflects the order's own state. `"1"` means the order has not settled yet — keep polling and do **not** credit it. `"3"` and `"5"` are final. `"0"` is not an order outcome: it is returned on every error response (where the body carries only `status` and `message`), and on a rare `200` whose state could not be determined. Never credit an order on `"0"`. Values are JSON strings, not numbers.

### POST https://admin.turbopay.ph/api/daifu

#### Create Withdrawal (Daifu)

Initiates a withdrawal / payout. Supports single withdrawal only.

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `merchant` | string | Yes | Unique merchant number. |
| `total_amount` | string | Yes | Withdrawal amount. |
| `order_id` | string | Yes | Unique merchant order number. |
| `bank` | string | Yes | Bank / e-wallet payout destination code (see [Withdrawal Bank Codes](#bank-codes-withdrawal)). |
| `bank_card_name` | string | Yes | Account holder name (or GCash number for GCash). |
| `bank_card_account` | string | Yes | Bank account number (or GCash number). |
| `bank_card_remark` | string | Yes | IFSC code, GCash number, or "no" if not applicable. |
| `callback_url` | string | Optional | URL notified when the withdrawal result is known. |
| `sign` | string | Optional | MD5 or HMAC-SHA256 signature (see Authentication). |

#### Success response — 200 OK

| Field | Type | Description |
| --- | --- | --- |
| `status` | string | "1" (success). |
| `message` | string | "Withdrawal request sent". |

> **Gateway timeout behavior:** if the gateway call times out, the transaction is kept in progress and the endpoint still returns `200` with `status: "1"` (the result is resolved later by the callback). A non-timeout gateway rejection rolls the transaction back and returns `500` with `status: "0"` and `"Withdrawal request failed"`.

### POST https://admin.turbopay.ph/api/me

#### Get Balance

Returns the merchant's available balance and pending (frozen) balance.

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `merchant` | string | Yes | Unique merchant number. |
| `sign` | string | Yes | MD5 or HMAC-SHA256 signature (see Authentication). |

#### Success response — 200 OK

| Field | Type | Description |
| --- | --- | --- |
| `merchant` | string | Echoed merchant id. |
| `merchant_display_name` | string | Merchant username. |
| `balance` | string | Available balance. |
| `pending_balance` | string | Pending / frozen balance. |
| `sign` | string | Echoed request signature. |

### POST https://admin.turbopay.ph/api/usdt/rates

#### Get USDT Rates

Returns our current USDT conversion rates.

> Rates are indicative and valid as of the as_of timestamp — re-query before each transaction rather than caching them.

#### Request body

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `merchant` | string | Yes | Unique merchant number. |
| `sign` | string | Yes | MD5 or HMAC-SHA256 signature (see Authentication). |

#### Success response — 200 OK

| Field | Type | Description |
| --- | --- | --- |
| `status` | string | "1" on success. |
| `message` | string | Response message. |
| `currency` | string | Fiat currency the rates are quoted in. |
| `topup_rate` | string | Fiat credited per USDT on a deposit. |
| `settlement_rate` | string | Fiat charged per USDT on a settlement / payout. |
| `as_of` | number | Unix seconds at which the rate was set. |

### POST (platform → merchant) callback_url

#### Callbacks (Platform → Merchant)

When a deposit or withdrawal reaches a final status, the platform notifies the merchant's `callback_url`. The common payload (deposit and withdrawal) is:

| Field | Type | Description |
| --- | --- | --- |
| `status` | number | 5 = success, 3 = failure. |
| `amount` | number | Transaction amount. |
| `sign` | string | MD5 or HMAC-SHA256 signature over the other payload fields, using the algorithm the order was created with. The X-Sign-Type header names it. sign, signature, ip, and remark are never part of the callback signature. |
| `message` | string | "成功" (success) or "拒絶" (failure). |
| `merchant` | string | Merchant id. |
| `order_id` | string | Order id. |
| `remark` | string | Gateway remark. Off by default, the field is not sent at all unless enabled for your merchant account. Contact support to have it enabled. sign, signature, ip, and remark are never part of the callback signature. |

> **Callback signatures** are computed with your merchant key, using the algorithm the order was created with: HMAC-SHA256 for orders you created with HMAC-SHA256, MD5 otherwise. If delivery of a withdrawal callback ultimately fails the transaction is rolled back to `PENDING`.

> Every callback carries an `X-Sign-Type` header, `HMAC-SHA256` or `MD5`, naming the algorithm of `sign`. The header is not part of the signature. You can also tell the two apart by length (64 or 32 characters).

## 6 Request / Response Examples

#### Create Deposit

```bash
curl -X POST "https://admin.turbopay.ph/api/transfer" \
  -H "Content-Type: application/json" \
  -H "x-forwarded-for: 203.0.113.10" \
  -d '{
    "merchant": "M100001",
    "payment_type": "1",
    "amount": 1000,
    "order_id": "ORDER-20260623-001",
    "bank_code": "gcash",
    "callback_url": "https://merchant.example.com/callbacks/deposit",
    "return_url": "https://merchant.example.com/return",
    "sign": "<signature>"
  }'
```

```json
{
  "status": "1",
  "message": "Transfer initiated successfully",
  "amount": 1000,
  "order_id": "ORDER-20260623-001",
  "redirect_url": "https://gateway.example/pay/abc123",
  "qrcode_url": "",
  "gcash_qr_url": "",
  "remark": null
}
```

#### Query Order

```bash
curl -X POST "https://admin.turbopay.ph/api/query" \
  -H "Content-Type: application/json" \
  -H "x-forwarded-for: 203.0.113.10" \
  -d '{
    "merchant": "M100001",
    "order_id": "ORDER-20260623-001",
    "sign": "<signature>"
  }'
```

```json
{
  "status": "5",
  "message": "Transaction completed successfully",
  "order_id": "ORDER-20260623-001",
  "amount": 1000
}
```

```json
{
  "status": "1",
  "message": "Transaction is waiting to be processed",
  "order_id": "ORDER-20260623-001",
  "amount": 1000
}
```

#### Create Withdrawal (Daifu)

```bash
curl -X POST "https://admin.turbopay.ph/api/daifu" \
  -H "Content-Type: application/json" \
  -H "x-forwarded-for: 203.0.113.10" \
  -d '{
    "merchant": "M100001",
    "total_amount": "5000",
    "order_id": "WD-20260623-001",
    "bank": "gcash",
    "bank_card_name": "09171234567",
    "bank_card_account": "09171234567",
    "bank_card_remark": "no",
    "callback_url": "https://merchant.example.com/callbacks/withdrawal",
    "sign": "<signature>"
  }'
```

```json
{
  "status": "1",
  "message": "Withdrawal request sent"
}
```

#### Get Balance

```bash
curl -X POST "https://admin.turbopay.ph/api/me" \
  -H "Content-Type: application/json" \
  -H "x-forwarded-for: 203.0.113.10" \
  -d '{
    "merchant": "M100001",
    "sign": "<signature>"
  }'
```

```json
{
  "merchant": "M100001",
  "merchant_display_name": "Turbopay_merchant_one",
  "balance": "50000.0000",
  "pending_balance": "10000.0000",
  "sign": "<signature>"
}
```

#### Get USDT Rates

```bash
curl -X POST "https://admin.turbopay.ph/api/usdt/rates" \
  -H "Content-Type: application/json" \
  -H "x-forwarded-for: 203.0.113.10" \
  -d '{
    "merchant": "M100001",
    "sign": "<signature>"
  }'
```

```json
{
  "status": "1",
  "message": "success",
  "currency": "PHP",
  "topup_rate": "55.44",
  "settlement_rate": "56.56",
  "as_of": 1754140213
}
```

#### Deposit / Withdrawal Callback (received by the merchant)

```json
{
  "status": 5,
  "amount": 1000,
  "sign": "<signature>",
  "message": "成功",
  "merchant": "M100001",
  "order_id": "ORDER-20260623-001"
}
```

## 7 Validation Rules

Each endpoint validates its body against a schema; a failure returns HTTP `400`.

| Endpoint | Field rules |
| --- | --- |
| `/api/transfer` | merchant string; payment_type coerced to string and must be "1"–"12"; amount number or string; order_id string; bank_code must be a known bank code; callback_url string; return_url string; sign string. |
| `/api/query` | merchant string; order_id string; sign string. |
| `/api/daifu` | merchant, total_amount, order_id, bank, bank_card_name, bank_card_account, bank_card_remark required; callback_url, sign optional. bank ∈ { gcash, PMP, usdt-trc, bpi, Unibank }. |
| `/api/me` | merchant string; sign string. |
| `/api/usdt/rates` | merchant string (min length 1); sign string (min length 1). |

## 8 Error Handling

All endpoints wrap their logic in try / catch and normalize thrown errors into a `message` and HTTP status. The response envelope differs per endpoint:

| Endpoint | Success status | Error status | Error HTTP status |
| --- | --- | --- | --- |
| `/api/transfer` | "1" | "0" | normalized, default 500 |
| `/api/query` | "1", "3" or "5" (order state) | "0" | normalized error status |
| `/api/daifu` | "1" | "0" | normalized (see special cases) |
| `/api/me` | (no status field) | "1" | normalized error status |
| `/api/usdt/rates` | "1" | "0" | normalized error status |

## 9 Bank Code Directory

Reference list of supported bank / e-wallet codes, split by direction: deposit channel codes accepted by `bank_code`, and withdrawal payout-destination codes accepted by `bank`.

#### Deposit (Transfer) Bank Codes

These are the only codes accepted by `bank_code` when creating a deposit via `/api/transfer`.

| Bank Name | bank_code |
| --- | --- |
| GCash | `gcash` |
| PayMaya Philippines | `PMP` |
| GoTyme Bank | `GOT` |
| USDT-TRC20 | `usdt-trc20` |
| QRPH | `qrph` |

#### Withdrawal (Payout) Destination Bank Codes

Full list of payout-destination bank / e-wallet codes accepted by `bank` when creating a withdrawal via `/api/daifu`.

| Bank Name | bank_code |
| --- | --- |
| GCash | `gcash` |
| PayMaya Philippines | `PMP` |
| USDT-TRC | `usdt-trc` |
| BPI Bank | `bpi` |
| BDO Unibank | `Unibank` |
| Union Bank of the Philippines | `UBP` |
| Alipay / Lazada Wallet | `ALIPAY` |
| ALLBANK (A Thrift Bank) | `AB` |
| Asia United Bank Corporation | `AUB` |
| Bangko Mabuhay | `BM` |
| Bank of China | `BCH` |
| Bank of Commerce | `BC` |
| BanKo, A Subsidiary of BPI | `BK` |
| BDO Network Bank | `BNB` |
| Binangonan Rural Bank / BRBDigital | `BRB` |
| Camalig Bank | `CB` |
| CARD Bank | `CARD Bank` |
| CARD SME Bank | `SME` |
| Cebuana Lhuillier Bank / Cebuana Xpress | `CLB` |
| China Bank Savings | `CBS` |
| China Banking Corporation | `CBC` |
| CIMB Philippines, Inc. | `CPI` |
| CIS Bayad Center / Bayad | `Bayad` |
| CTBC Bank (Philippines) Corporation | `CTBC` |
| DCPay / COINS.PH | `Coins` |
| Development Bank of the Philippines | `DBP` |
| Dumaguete City Development Bank | `DCDB` |
| Dungganon Bank | `DB` |
| East West Banking Corporation | `EWBC` |
| East West Rural Bank / Komo | `Komo` |
| Entrepreneur Rural Bank, Inc./ENTRP | `ERB` |
| Equicom Savings Bank, Inc. | `ESB` |
| GoTyme Bank | `GOT` |
| GrabPay | `GP` |
| I-Remit / iCASH | `IRI` |
| Infoserve / Nationlink | `IEM` |
| ISLA Bank | `ISLA` |
| LANDBANK / OFBank | `LBOB` |
| Legazpi Saving Bank | `LSB` |
| Luzon Development Bank | `LDB` |
| Malayan Bank Savings and Mortgage Bank, Inc. | `MBS` |
| Maya Bank, Inc. | `MYA` |
| Maybank Philippines | `MBP` |
| Metropolitan Bank and Trust Co | `mbt` |
| Mindanao Consolidated CoopBank | `MCCB` |
| Netbank | `NB` |
| OmniPay, Inc. | `OP` |
| Own Bank | `OWN` |
| Pacific Ace Savings Bank | `PAS` |
| PalawanPay | `PPS` |
| Partner Rural Bank (Cotabato), Inc. | `PRB` |
| Philippine National Bank | `PNB` |
| Philippine Bank of Communications | `PBC` |
| Philippine Business Bank | `PBB` |
| Philippine Savings Bank | `PSB` |
| Philippine Trust Company | `PTC` |
| Producers Bank | `PDB` |
| Queenbank | `QB` |
| Quezon Capital Rural Bank | `QCRB` |
| RCBC/DiskarTech | `RCBC` |
| Robinsons Bank Corporation | `RBB` |
| Rural Bank of Guinobatan / Asenso | `Asenso` |
| Seabank | `SB` |
| Security Bank Corporation | `SBC` |
| ShopeePay | `SP` |
| SpeedyPay/eMango Pay | `SPP` |
| Standard Chartered Bank | `SCB` |
| Starpay | `STP` |
| Sterling Bank of Asia | `SLB` |
| Sun Savings Bank | `SSB` |
| TayoCash | `TC` |
| Tonik Bank | `TDB` |
| TraxionPay/DigiCOOP/COOPNET | `TPI` |
| UCPB Savings Bank | `USB` |
| UnionDigital Bank | `UDB` |
| United Coconut Planters Bank (UCPB) | `UCPB` |
| UNO Digital Bank | `UNO` |
| USDT-ERC | `ERC` |
| USSC Money Services | `USSC` |
| Veterans Bank | `VB` |
| Wealth Development Bank | `WDB` |
| Zybi Tech Inc. / JuanCash | `JC` |
| Philippine Digital Asset Exchange, Inc. | `PDAX` |
| Paymongo | `paymongo` |
| QRPH | `qrph` |
| QRPH2 | `qrph2` |
| HSBC Bank | `HSBC` |
| QRPH3 | `qrph3` |
| USDT-TRC20 | `usdt-trc20` |

## 10 Frequently Asked Questions

The questions merchants ask most often when integrating deposits, withdrawals, callbacks, and reconciliation. Every answer below describes how the API behaves as deployed — where one contradicts an older integration note you were given, this page is the correct one.

### Status codes and channels

#### Does `status: "1"` mean my payment succeeded?

No — and this is the most expensive mistake an integration can make. `status` means different things depending on where you read it. On a [/api/transfer](#endpoint-transfer) or [/api/daifu](#endpoint-daifu) **response**, `"1"` means the request was accepted, not that money moved. On [/api/query](#endpoint-query), `"1"` means **waiting** — the order has not settled and must not be credited. Callbacks are a third vocabulary: they are sent only for final outcomes and carry `5` or `3`, never `1`.

| Where you read it | 0 | 1 | 3 | 5 |
| --- | --- | --- | --- | --- |
| `/api/transfer` · `/api/daifu` response | Request rejected | Request accepted — nothing paid yet | — | — |
| `/api/query` response | Error, or state unknown — never credit | Waiting — do not credit | Failed — final | Success — safe to credit |
| Callback (platform → merchant) | — | — | Failed — final | Success — safe to credit |

> Only two things authorise crediting an order: `"5"` from [/api/query](#endpoint-query), or `5` on a signature-verified callback. Nothing else — `"1"` least of all — means paid.

#### Which `bank_code` values can I use to open a deposit?

Only the deposit-channel codes listed under [Deposit Bank Codes](#bank-codes-deposit) are accepted by `bank_code` on [/api/transfer](#endpoint-transfer). The longer directory under [Withdrawal Bank Codes](#bank-codes-withdrawal) holds payout destinations for `/api/daifu` and is rejected on a deposit. `payment_type` is a separate field — ask your account manager which types are enabled for you.

#### Are GoTyme and QRPH available as withdrawal destinations?

The codes accepted by `bank` on [/api/daifu](#endpoint-daifu) are listed under [Withdrawal Bank Codes](#bank-codes-withdrawal), but that directory is the full code vocabulary, not a statement of what is live for you. Payout channel availability is configured per merchant.

> **Confirm with your account manager which payout channels are enabled on your account before building a payout UI around them.** A channel that is not enabled for you is rejected at submission, whatever the directory lists.

#### A deposit returns `redirect_url`, `qrcode_url` and `gcash_qr_url`. Which one do I send the payer to?

Whichever one has a value. Not every field is filled on every order — the ones that do not apply come back as empty strings. Read all three and use the first non-empty value, in whatever order suits your UI. Do not hardcode a single field: the one you see today is not guaranteed to be the one you get tomorrow.

### Deposit flow

#### `/api/transfer` returned `status: "1"`. Can I show the payment page?

Yes. `"1"` on the [/api/transfer](#endpoint-transfer) response means the order was created and the payment URL is valid, so you can send the payer to it. It says nothing about payment. Leave the order unpaid in your system until a callback or [/api/query](#endpoint-query) confirms it.

#### When is it safe to credit a deposit to a player?

When all five of these hold: the callback carries your `merchant` id; `order_id` matches an order you opened and have **not already credited**; `amount` matches what you expected; `sign` recomputes correctly with your merchant key; and `status` is `5`. If any one fails, do not credit. Make the `order_id` check idempotent — the same callback can arrive more than once, both from delivery retries and from a support-triggered resend.

#### I have not received a callback. Does that mean the deposit failed?

No. Callbacks are sent only when an order reaches a final state, and they only ever carry `5` or `3`. There is no "still processing" callback — a pending order is simply silent, and silence is not an outcome. Poll [/api/query](#endpoint-query) instead: `"1"` there is the waiting signal, and it means **do not credit**.

### Withdrawal flow

#### `/api/daifu` returned `status: "1"`. Has the payout been sent?

No. `"1"` means the withdrawal was accepted for processing. The outcome is decided later and delivered by callback. Hold the funds as in-flight in your own ledger — do not mark the withdrawal paid, and do not release the amount back to the customer's balance either.

#### How do I tell a rejected withdrawal from one that is still processing?

By the HTTP status together with `status` on the [/api/daifu](#endpoint-daifu) response. A `500` with `status: "0"` is a rejection — the transaction was rolled back and nothing was sent. A `200` with `status: "1"` is accepted and in progress; this includes the case where the payout timed out while being processed, which the callback resolves later. A `504` is neither — see the next answer.

#### The withdrawal request timed out or returned `504`. Should I resubmit?

**No. Do not resubmit.** A timeout means the payout may already be in flight, and resubmitting is how a customer gets paid twice. Treat the order as unresolved, resolve it with [/api/query](#endpoint-query), and contact support if it does not settle. This is a different situation from a confirmed rejection, which is safe to reissue.

> Never retry on a timeout, on a `504`, or on any error that tells you not to resubmit. **"No answer" is not "no payment".**

#### A withdrawal failed. Can I retry it with the same order number?

No — `order_id` must be unique, so a retry is always a **new order with a new order number**. Only reissue when the failure is confirmed: a `500` with `status: "0"`, or a callback carrying `status: 3`. If the outcome is uncertain in any way, resolve it with [/api/query](#endpoint-query) first.

#### When may I mark a withdrawal as successfully paid?

Only on a signature-verified callback carrying `status: 5`, or a `"5"` from [/api/query](#endpoint-query). An accepted `/api/daifu` response is not a payout confirmation.

#### Does the withdrawal callback carry my order number?

Yes. `order_id` on the callback is the same merchant order number you submitted, for withdrawals exactly as for deposits. Match on `order_id` together with `merchant`.

### Callbacks and signing

#### Which signature algorithm should I use?

**HMAC-SHA256**, for new integrations and the next time you change an existing one. MD5 still works and is accepted alongside HMAC-SHA256, but it will be retired later, with notice. See [Migrating from MD5 to HMAC-SHA256](#migrating).

#### Do I need a new key for HMAC-SHA256?

No. HMAC-SHA256 uses the same `merchant_key` you already sign MD5 requests with. Nothing changes on your account; you only change how `sign` is computed.

#### What exactly does my callback endpoint have to return?

**HTTP 2xx, within 5 seconds.** That is the entire contract. The response body is logged but never inspected — a `200` carrying `{"status": false}` counts as acknowledged, and an error reported in the body will not cause a redelivery.

> The 5-second timeout is the operative constraint. Reply first and do your accounting work **after** you have replied — a slow endpoint is a dropped callback, and a dropped callback is only retried when the connection itself failed.

#### If my callback endpoint fails, will you retry?

Only for network-level failures. If the connection times out, resets, or aborts, delivery is retried up to **3 attempts, 3 seconds apart, with a 5-second timeout each**. Every other failure — including an HTTP 500 or any other non-2xx from your endpoint — gets **no retry at all**.

> Callbacks are best-effort notification, not guaranteed delivery. Every integration needs a reconciliation job that polls [/api/query](#endpoint-query) for orders still open, or payments will be lost silently.

#### How do I verify a deposit callback signature?

With the algorithm the order was created with, using the steps in [Authentication](#authentication): exclude `sign`, `signature`, `ip`, and `remark`, sort the remaining keys in ASCII ascending order, and join them as `key=value` with `&`. For **HMAC-SHA256** (a 64-character `sign`, header `X-Sign-Type: HMAC-SHA256`), compute HMAC-SHA256 of that string with your merchant key. For **MD5** (32 characters), append `&key=your_merchant_key` and MD5 the result. Compare against `sign` as lowercase hex. Note that callbacks arrive as `multipart/form-data`, not JSON. [Migrating](#migrating) has code that handles both.

#### Is the withdrawal callback signed the same way as the deposit callback?

Yes. The algorithm is the same as for deposits, HMAC-SHA256 or MD5, whichever the order was created with, and the signed fields are the same too. Exclude `sign`, `signature`, `ip`, and `remark` from callback verification. `remark` is never part of the signature, on a deposit or a withdrawal.

> Exclude `sign`, `signature`, `ip`, and `remark` before sorting. Including `remark` because it arrived in the body produces a signature mismatch on every callback that carries one.

#### My recomputed callback signature never matches. What should I check?

First, see which algorithm signed it: a 64-character `sign` (or `X-Sign-Type: HMAC-SHA256`) is HMAC-SHA256, a 32-character one is MD5. For HMAC-SHA256, check first that you **removed the `&key=` suffix**. The key goes only into the HMAC function. Then, for both, in order: (1) you excluded `sign`, `signature`, `ip`, and `remark` from the string; (2) you included every other field you received; (3) keys are sorted ASCII ascending, not left in arrival order; (4) you signed the **raw values exactly as received**. `amount` arrives with six decimal places (`100.000000`), and reformatting or casting it to a number before hashing breaks the signature; (5) you used your merchant key, not your merchant id, as the HMAC key, or after `&key=` for MD5; (6) you are comparing lowercase hex.

### Reconciliation

#### Does `/api/query` work for withdrawals too?

Yes. [/api/query](#endpoint-query) looks an order up by `order_id` for deposits and withdrawals alike — there is no separate payout query endpoint.

#### How long should I wait before querying a pending order?

Give an order a few minutes before treating a missing callback as a problem — settlement latency depends on the payment channel. Poll on a backoff rather than in a tight loop, and keep polling until you see `"3"` or `"5"`: those are the only final values.

> If you need a firm threshold for a specific channel — the point at which a pending order should be escalated rather than polled again — ask your account manager, since it differs from one payment channel to the next.

#### Should I query before retrying an uncertain withdrawal?

Always. A retry issued without confirming the original is how a payout goes out twice. Query the original `order_id` first; reissue only when it comes back `"3"`, and then under a new order number. If it comes back `"1"` or `"0"`, keep waiting or escalate — do not resubmit.

#### What do the `/api/query` status values mean?

The full table is under [Query Order](#endpoint-query) above: `"1"` waiting, `"3"` failed, `"5"` success, `"0"` error or unknown. The values are JSON **strings**, not numbers — `{"status": "5"}`, never `{"status": 5}`. Branch on `status`, never on the English `message` text, which is not a stable interface.

#### `/api/query` returned `"0"`. Did the order fail?

No — `"0"` is not an order outcome, and it covers two different events. On a non-2xx response it means the **request** failed (bad signature, IP not whitelisted, order not found); the body then carries only `status` and `message`, with no `order_id` or `amount`, and says nothing about any payment. On a `200` it means the order exists but its state could not be mapped — rare, and worth raising with support. In neither case may you credit the order or mark it failed.

### Amounts

#### What format does `amount` arrive in on a callback?

Always a decimal string carrying six decimal places — an order for 100 arrives as `100.000000`. That exact string is what the signature is computed over. Compare it against your own order **numerically**: a string comparison against `100` or `100.00` fails on every otherwise valid callback.

> Verify the signature over the raw `100.000000` string first, then parse it to a number for the amount check. Doing it the other way round — normalising the value and then hashing — is the most common cause of a mismatch.

#### The callback amount does not match my order amount. What now?

Do not credit or settle on it. First rule out the six-decimal format — `100.000000` is 100, so compare numerically rather than as strings. If the amounts still disagree, leave the order open, confirm the position with [/api/query](#endpoint-query), and raise it with support quoting your order number and the amount you received.

### Order numbers and idempotency

#### What happens if I reuse an `order_id`?

It is rejected — HTTP `409`, code `DUPLICATE`, message `"Duplicate order id"`. It does not replay the original request, and it does not return the original transaction.

> `order_id` is a uniqueness constraint, **not an idempotency key**. Resubmitting the same order number after a network failure tells you nothing about the first attempt: a `409` means an order with that number exists, not that it was paid. Only [/api/query](#endpoint-query) can tell you what became of it.

#### How do I resubmit safely after a request fails?

Establish what happened to the first attempt before sending anything. Query the original `order_id`: `"3"` means it failed and a fresh order number is safe; `"5"` means it succeeded and you must not resend; `"1"` means it is still open, so wait. A `409` on a resubmit only tells you the order exists — it is not an answer.

> A timed-out or `504` withdrawal is the case where a new order number is **not** automatically safe: the original may already be in flight, so a second order pays twice. Resolve the first one before issuing anything.

#### Are there rules for what an `order_id` can contain?

The platform accepts any non-empty string and stores it exactly as sent — no imposed length or character format. It is echoed back verbatim on [/api/query](#endpoint-query) and on every callback, so it is the key you match on. Two practical constraints: never reuse a number, even for an order that failed; and keep it plain ASCII with no spaces, `&` or `=`, since callbacks are delivered as `multipart/form-data` fields and the value is signed exactly as sent.

### Balances, fees, and settlement

#### How do I check my balance?

[/api/me](#endpoint-me) returns `balance` (available) and `pending_balance` (frozen — see the next answer). Both are returned as **strings**, so parse them as decimals rather than relying on your JSON library's number handling.

#### Why did my balance drop before the withdrawal completed?

Because an accepted withdrawal is deducted immediately. The payout amount plus its fee leaves `balance` and moves into `pending_balance` the moment the order is accepted, before the money has actually been sent. When the payout settles it leaves `pending_balance` for good; if it fails, it moves back into `balance`. So `balance` alone will not match your own ledger mid-flight — reconcile against `balance` plus `pending_balance`.

#### Is the fee taken out of the amount, or added on top?

It depends on direction. On a **deposit** the fee is deducted: a 100 deposit at a 2% rate credits 98. On a **withdrawal** the fee is added: a 100 payout at 2% debits 102. What moves in your balance is the settled amount, and it equals the order amount only when your rate is zero.

#### Which fee rate applies to my transactions?

Your own contracted rate, resolved per transaction from your account's configuration — the payment channel used does not change what you are charged, and our own processing costs are not passed through to you. If your account has no rate configured for a transaction, it is **rejected** rather than processed at zero: you get a configuration error on our side, with a support reference to quote.

#### I got `Insufficient balance`, but my balance looks high enough.

The check is against the payout amount **plus its fee**, not the payout alone, and it runs against `balance` only — funds already held in `pending_balance` by other in-flight withdrawals do not count toward it. A 100,000 payout on a 2% rate needs 102,000 available.

### Access and rejections

#### My request is rejected with `Signature verification failed`. What should I check?

That is `INVALID_SIGNATURE` (HTTP `401`) on the request **you** sent — for the other direction, see the callback answer above. For HMAC-SHA256 (a 64-character `sign`), check first that you **removed the `&key=` suffix**: the key goes only into the HMAC function. Then check in order: `sign` is excluded from the string you sign; every other field you sent is included; keys are sorted ASCII ascending; values are exactly what is in your request body; you used your merchant key (the key, not your merchant id) — as the HMAC key, or appended as `&key=` for MD5; and the result is lowercase hex, 64 characters for HMAC-SHA256 or 32 for MD5. [Authentication](#authentication) has the worked example for both.

#### I get `IP not found in allowed IPs for the merchant`.

That is `IP_NOT_WHITELISTED` (HTTP `403`). Every merchant endpoint — deposit, withdrawal, query and balance — checks the calling IP against the allowlist on your account, so it applies to every request you make whatever the payment channel. Send your outbound addresses to your account manager to have them added; if you call from autoscaling infrastructure, send the whole egress range rather than a single address you happened to observe.

#### A payout was rejected with `This account is not allowed to receive withdrawals`.

The destination account is blocked. This is a standing decision about that account, not a transient failure — the same payout to the same destination is rejected every time it is attempted.

> Do not build a retry or a backoff around this rejection; it will never succeed on its own. Route the customer to a different payout account, or contact support if you believe the block is wrong.

### Diagnostics and support

#### What is the `(ref: …)` at the end of some error messages?

A support reference: eight lowercase hex characters identifying the log entry for that exact request. **Every 5xx carries one**, as do processing failures you cannot act on yourself. `4xx` responses deliberately do not — those are yours to fix and a reference would be noise. Quoting it is what lets support land on the failing request instead of searching by timestamp.

#### What should I include when raising a problem with support?

Your merchant id, the `order_id`, the timestamp with its timezone, and the support reference if the error carried one. Add the exact response you received — status code and body — and, for a callback problem, the raw form fields as they arrived. That is usually enough to resolve it in one round trip; without the order number and the reference it takes several.

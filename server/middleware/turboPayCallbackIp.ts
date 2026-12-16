import { isIP } from 'node:net';
import { NextFunction, Request, Response } from 'express';

function normalizeIpAddress(ipAddress: string | undefined): string | undefined {
  const normalizedAddress = ipAddress?.trim().toLowerCase();
  if (!normalizedAddress) return undefined;
  return normalizedAddress.startsWith('::ffff:')
    ? normalizedAddress.slice('::ffff:'.length)
    : normalizedAddress;
}

export function isTurboPayCallbackIpAllowed(requestIp: string | undefined, allowedIp: string | undefined): boolean {
  const normalizedRequestIp = normalizeIpAddress(requestIp);
  const normalizedAllowedIp = normalizeIpAddress(allowedIp);
  return Boolean(
    normalizedRequestIp &&
    normalizedAllowedIp &&
    isIP(normalizedRequestIp) &&
    isIP(normalizedAllowedIp) &&
    normalizedRequestIp === normalizedAllowedIp
  );
}

export function turboPayCallbackIpMiddleware(req: Request, res: Response, next: NextFunction): void {
  const allowedIp = process.env.TURBOPAY_CALLBACK_IP;
  if (!allowedIp || !isIP(normalizeIpAddress(allowedIp) || '')) {
    console.error('[TurboPay Callback IP Config Error] TURBOPAY_CALLBACK_IP is not configured.');
    res.status(503).json({ success: false, message: 'Payment callback is not configured.' });
    return;
  }

  if (!isTurboPayCallbackIpAllowed(req.ip, allowedIp)) {
    res.status(403).json({ success: false, message: 'Callback source IP is not allowed.' });
    return;
  }

  next();
}

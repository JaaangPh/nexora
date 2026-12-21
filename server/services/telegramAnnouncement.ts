import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { firestore } from '../database/firebase.js';

export const TELEGRAM_ANNOUNCEMENT_INTERVALS = [15, 30, 60, 120, 360, 720, 1440] as const;
export const TELEGRAM_ANNOUNCEMENT_MAX_IMAGE_LENGTH = 900_000;

export type TelegramAnnouncementInterval = typeof TELEGRAM_ANNOUNCEMENT_INTERVALS[number];

export interface TelegramAnnouncementSettings {
  enabled: boolean;
  chatId: string;
  text: string;
  imageUrl: string;
  intervalMinutes: TelegramAnnouncementInterval;
  updatedAt: number;
  nextRunAt: number | null;
  lastSentAt: number | null;
  lastError: string;
}

export interface TelegramAnnouncementDraft {
  enabled: boolean;
  chatId: string;
  text: string;
  imageUrl: string;
  intervalMinutes: TelegramAnnouncementInterval;
}

export const DEFAULT_TELEGRAM_ANNOUNCEMENT_TEXT = [
  '🚀 NEW FEATURE ALERT! 💙',
  '',
  'You can now generate your own Referral Link QR Code, download it, and share it with anyone!',
  '',
  '💸 Share your QR code, invite friends, and earn 20% COMMISSION from every direct referral shoe purchase!',
  '',
  'The more you share, the more you earn! 💰',
  '',
  'STEPM MOVEMENT — MAKE EVERY MOVE MATTER! 👟💙',
].join('\n');

const announcementRef = () => firestore.collection('app_config').doc('telegram_announcement');

function getDefaultChatId(): string {
  return process.env.TELEGRAM_ANNOUNCEMENT_CHAT_ID?.trim()
    || process.env.TELEGRAM_GROUP_CHAT_ID?.trim()
    || '';
}

function normalizeSettings(data?: FirebaseFirestore.DocumentData): TelegramAnnouncementSettings {
  const intervalMinutes = TELEGRAM_ANNOUNCEMENT_INTERVALS.find(
    (interval) => interval === data?.intervalMinutes,
  ) ?? 60;

  return {
    enabled: data?.enabled === true,
    chatId: typeof data?.chatId === 'string' ? data.chatId : getDefaultChatId(),
    text: typeof data?.text === 'string' ? data.text : DEFAULT_TELEGRAM_ANNOUNCEMENT_TEXT,
    imageUrl: typeof data?.imageUrl === 'string' ? data.imageUrl : '',
    intervalMinutes,
    updatedAt: typeof data?.updatedAt === 'number' ? data.updatedAt : 0,
    nextRunAt: typeof data?.nextRunAt === 'number' ? data.nextRunAt : null,
    lastSentAt: typeof data?.lastSentAt === 'number' ? data.lastSentAt : null,
    lastError: typeof data?.lastError === 'string' ? data.lastError : '',
  };
}

export async function getTelegramAnnouncementSettings(): Promise<TelegramAnnouncementSettings> {
  const snapshot = await announcementRef().get();
  return normalizeSettings(snapshot.data());
}

export async function saveTelegramAnnouncementSettings(
  draft: TelegramAnnouncementDraft,
): Promise<TelegramAnnouncementSettings> {
  const ref = announcementRef();
  const currentSnapshot = await ref.get();
  const current = normalizeSettings(currentSnapshot.data());
  const now = Date.now();
  const nextRunAt = draft.enabled ? now + draft.intervalMinutes * 60_000 : null;

  const settings: TelegramAnnouncementSettings = {
    ...draft,
    updatedAt: now,
    nextRunAt,
    lastSentAt: current.lastSentAt,
    lastError: '',
  };

  await ref.set(settings);
  return settings;
}

function getBotToken(): string {
  return process.env.TELEGRAM_ANNOUNCEMENT_BOT_TOKEN?.trim()
    || process.env.TELEGRAM_BOT_TOKEN?.trim()
    || '';
}

function validateSendSettings(settings: TelegramAnnouncementSettings): void {
  if (!getBotToken()) {
    throw new Error('Set TELEGRAM_ANNOUNCEMENT_BOT_TOKEN or TELEGRAM_BOT_TOKEN in the backend environment.');
  }
  if (!settings.chatId.trim()) {
    throw new Error('Enter the Telegram group or channel chat ID in the admin settings.');
  }
  if (!settings.text.trim() || settings.text.length > 1024) {
    throw new Error('Telegram announcement text must contain 1 to 1,024 characters.');
  }
}

async function callTelegram(method: string, body: BodyInit, contentType?: string): Promise<void> {
  const token = getBotToken();
  const headers = contentType ? { 'Content-Type': contentType } : undefined;
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(15_000),
  });

  const result: unknown = await response.json();
  const telegramResult = result && typeof result === 'object'
    ? result as { ok?: unknown; description?: unknown }
    : null;
  if (!response.ok || telegramResult?.ok !== true) {
    const description = typeof telegramResult?.description === 'string'
      ? ` ${telegramResult.description}`
      : '';
    throw new Error(`Telegram ${method} failed with HTTP ${response.status}.${description}`);
  }
}

export async function sendTelegramAnnouncement(settings: TelegramAnnouncementSettings): Promise<void> {
  validateSendSettings(settings);
  const image = settings.imageUrl.trim();

  if (!image) {
    await callTelegram(
      'sendMessage',
      JSON.stringify({
        chat_id: settings.chatId,
        text: settings.text,
        disable_web_page_preview: true,
      }),
      'application/json',
    );
    return;
  }

  const dataUrlMatch = image.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/i);
  if (dataUrlMatch) {
    const mimeType = dataUrlMatch[1].toLowerCase();
    const imageBytes = new Uint8Array(Buffer.from(dataUrlMatch[2], 'base64'));
    const form = new FormData();
    form.set('chat_id', settings.chatId);
    form.set('caption', settings.text);
    form.set(
      'photo',
      new Blob([imageBytes], { type: mimeType }),
      mimeType === 'image/png' ? 'announcement.png' : 'announcement.jpg',
    );
    await callTelegram('sendPhoto', form);
    return;
  }

  await callTelegram(
    'sendPhoto',
    JSON.stringify({
      chat_id: settings.chatId,
      photo: image,
      caption: settings.text,
    }),
    'application/json',
  );
}

export async function sendTelegramAnnouncementNow(settings: TelegramAnnouncementSettings): Promise<void> {
  await sendTelegramAnnouncement(settings);
  await announcementRef().set({
    lastSentAt: Date.now(),
    lastError: '',
  }, { merge: true });
}

interface ClaimedAnnouncement {
  lockId: string;
  settings: TelegramAnnouncementSettings;
}

async function claimDueAnnouncement(now: number): Promise<ClaimedAnnouncement | null> {
  const ref = announcementRef();
  return firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const settings = normalizeSettings(snapshot.data());
    const data = snapshot.data();
    const lockUntil = typeof data?.lockUntil === 'number' ? data.lockUntil : 0;
    if (!snapshot.exists || !settings.enabled || settings.nextRunAt === null || settings.nextRunAt > now || lockUntil > now) {
      return null;
    }

    const lockId = randomUUID();
    transaction.set(ref, { lockId, lockUntil: now + 60_000 }, { merge: true });
    return { lockId, settings };
  });
}

async function updateClaimedAnnouncement(
  lockId: string,
  update: Record<string, unknown>,
): Promise<void> {
  const ref = announcementRef();
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.lockId !== lockId) return;
    transaction.set(ref, {
      ...update,
      lockId: FieldValue.delete(),
      lockUntil: FieldValue.delete(),
    }, { merge: true });
  });
}

export async function sendDueTelegramAnnouncement(now = Date.now()): Promise<boolean> {
  const claim = await claimDueAnnouncement(now);
  if (!claim) return false;

  try {
    await sendTelegramAnnouncement(claim.settings);
    const sentAt = Date.now();
    await updateClaimedAnnouncement(claim.lockId, {
      lastSentAt: sentAt,
      nextRunAt: sentAt + claim.settings.intervalMinutes * 60_000,
      lastError: '',
    });
    console.info('[Telegram Announcement] Scheduled post sent.');
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown Telegram send failure.';
    await updateClaimedAnnouncement(claim.lockId, { lastError: message });
    throw error;
  }
}

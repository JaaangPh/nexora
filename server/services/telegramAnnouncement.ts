import { randomUUID } from 'node:crypto';
import { firestore } from '../database/firebase.js';

export const TELEGRAM_ANNOUNCEMENT_INTERVALS = [15, 30, 60, 120, 360, 720, 1440] as const;
export const TELEGRAM_ANNOUNCEMENT_MAX_IMAGE_LENGTH = 900_000;
export const TELEGRAM_ANNOUNCEMENT_MAX_ITEMS = 10;
export const TELEGRAM_ANNOUNCEMENT_MAX_RECIPIENTS = 20;
export const TELEGRAM_ANNOUNCEMENT_MAX_SAVED_DESTINATIONS = 100;

export type TelegramAnnouncementInterval = typeof TELEGRAM_ANNOUNCEMENT_INTERVALS[number];

export interface TelegramAnnouncementDestination {
  chatId: string;
  topicId: string;
}

export interface TelegramAnnouncementSettings {
  id: string;
  enabled: boolean;
  destinations: TelegramAnnouncementDestination[];
  text: string;
  imageUrl: string;
  intervalMinutes: TelegramAnnouncementInterval;
  updatedAt: number;
  nextRunAt: number | null;
  lastSentAt: number | null;
  lastError: string;
}

export type TelegramAnnouncementDraft = Pick<
  TelegramAnnouncementSettings,
  'id' | 'enabled' | 'destinations' | 'text' | 'imageUrl' | 'intervalMinutes'
>;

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
const announcementItems = () => announcementRef().collection('items');

function getDefaultDestinations(): TelegramAnnouncementDestination[] {
  const chatId = process.env.TELEGRAM_ANNOUNCEMENT_CHAT_ID?.trim()
    || process.env.TELEGRAM_GROUP_CHAT_ID?.trim()
    || '';
  return chatId ? [{ chatId, topicId: '' }] : [];
}

function normalizeAnnouncement(data: FirebaseFirestore.DocumentData, index: number): TelegramAnnouncementSettings {
  const intervalMinutes = TELEGRAM_ANNOUNCEMENT_INTERVALS.find(
    (interval) => interval === data.intervalMinutes,
  ) ?? 60;
  const destinations = Array.isArray(data.destinations)
    ? data.destinations.flatMap((destination: unknown) => {
      if (!destination || typeof destination !== 'object') return [];
      const item = destination as Record<string, unknown>;
      if (typeof item.chatId !== 'string') return [];
      return [{
        chatId: item.chatId,
        topicId: typeof item.topicId === 'string'
          ? item.topicId
          : typeof item.topicId === 'number' ? String(item.topicId) : '',
      }];
    })
    : Array.isArray(data.chatIds)
      ? data.chatIds
        .filter((chatId: unknown): chatId is string => typeof chatId === 'string')
        .map((chatId: string) => ({ chatId, topicId: '' }))
      : typeof data.chatId === 'string' && data.chatId
        ? [{ chatId: data.chatId, topicId: '' }]
        : [];

  return {
    id: typeof data.id === 'string' && data.id ? data.id : `legacy-${index + 1}`,
    enabled: data.enabled === true,
    destinations,
    text: typeof data.text === 'string' ? data.text : DEFAULT_TELEGRAM_ANNOUNCEMENT_TEXT,
    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
    intervalMinutes,
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
    nextRunAt: typeof data.nextRunAt === 'number' ? data.nextRunAt : null,
    lastSentAt: typeof data.lastSentAt === 'number' ? data.lastSentAt : null,
    lastError: typeof data.lastError === 'string' ? data.lastError : '',
  };
}

function normalizeAnnouncements(data?: FirebaseFirestore.DocumentData): TelegramAnnouncementSettings[] {
  if (data && (
    typeof data.enabled === 'boolean'
    || typeof data.chatId === 'string'
    || typeof data.text === 'string'
  )) {
    return [normalizeAnnouncement(data, 0)];
  }

  return [];
}

function sortAnnouncements(items: FirebaseFirestore.QueryDocumentSnapshot[]): TelegramAnnouncementSettings[] {
  return items
    .sort((left, right) => {
      const leftPosition = typeof left.data().position === 'number' ? left.data().position : 0;
      const rightPosition = typeof right.data().position === 'number' ? right.data().position : 0;
      return leftPosition - rightPosition || left.id.localeCompare(right.id);
    })
    .map((item, index) => normalizeAnnouncement({ ...item.data(), id: item.id }, index));
}

async function migrateLegacyAnnouncement(): Promise<void> {
  const ref = announcementRef();
  const itemsRef = announcementItems();
  await firestore.runTransaction(async (transaction) => {
    const [itemsSnapshot, parentSnapshot] = await Promise.all([
      transaction.get(itemsRef),
      transaction.get(ref),
    ]);
    const parentData = parentSnapshot.data();
    if (itemsSnapshot.size > 0 || parentData?.multiAnnouncementSchemaVersion === 1) return;
    if (!parentData || !normalizeAnnouncements(parentData).length) return;

    const legacy = normalizeAnnouncement(parentData, 0);
    transaction.set(itemsRef.doc(legacy.id), { ...legacy, position: 0 });
    transaction.set(ref, { multiAnnouncementSchemaVersion: 1 }, { merge: true });
  });
}

function createInitialAnnouncement(): TelegramAnnouncementSettings {
  return {
    id: 'default',
    enabled: false,
    destinations: getDefaultDestinations(),
    text: DEFAULT_TELEGRAM_ANNOUNCEMENT_TEXT,
    imageUrl: '',
    intervalMinutes: 60,
    updatedAt: 0,
    nextRunAt: null,
    lastSentAt: null,
    lastError: '',
  };
}

export async function getTelegramAnnouncementSettings(): Promise<TelegramAnnouncementSettings[]> {
  let snapshot = await announcementItems().get();
  if (!snapshot.size) {
    await migrateLegacyAnnouncement();
    snapshot = await announcementItems().get();
  }
  if (snapshot.size) return sortAnnouncements(snapshot.docs);

  const parent = await announcementRef().get();
  return parent.data()?.multiAnnouncementSchemaVersion === 1
    ? []
    : [createInitialAnnouncement()];
}

function normalizeDestinationList(value: unknown): TelegramAnnouncementDestination[] {
  if (!Array.isArray(value)) return [];
  const destinations = value.flatMap((item: unknown) => {
    if (typeof item === 'string') return [{ chatId: item, topicId: '' }];
    if (!item || typeof item !== 'object') return [];
    const destination = item as Record<string, unknown>;
    if (typeof destination.chatId !== 'string') return [];
    return [{
      chatId: destination.chatId,
      topicId: typeof destination.topicId === 'string'
        ? destination.topicId
        : typeof destination.topicId === 'number' ? String(destination.topicId) : '',
    }];
  });
  const unique = new Map<string, TelegramAnnouncementDestination>();
  destinations.forEach((destination) => {
    unique.set(`${destination.chatId}\u0000${destination.topicId}`, destination);
  });
  return [...unique.values()];
}

export async function getTelegramAnnouncementDestinations(): Promise<TelegramAnnouncementDestination[]> {
  const snapshot = await announcementRef().get();
  const saved = normalizeDestinationList(snapshot.data()?.destinations);
  const configured = (await getTelegramAnnouncementSettings()).flatMap((item) => item.destinations);
  return normalizeDestinationList([...saved, ...configured]);
}

export async function saveTelegramAnnouncementDestinations(
  destinations: TelegramAnnouncementDestination[],
): Promise<TelegramAnnouncementDestination[]> {
  await announcementRef().set({ destinations }, { merge: true });
  return destinations;
}

export async function saveTelegramAnnouncementSettings(
  drafts: TelegramAnnouncementDraft[],
): Promise<TelegramAnnouncementSettings[]> {
  const parentRef = announcementRef();
  const itemsRef = announcementItems();
  const now = Date.now();

  return firestore.runTransaction(async (transaction) => {
    const [itemsSnapshot] = await Promise.all([
      transaction.get(itemsRef),
      transaction.get(parentRef),
    ]);
    const current = sortAnnouncements(itemsSnapshot.docs);
    const currentById = new Map(current.map((item) => [item.id, item]));
    const requestedIds = new Set(drafts.map((draft) => draft.id));
    const announcements = drafts.map((draft): TelegramAnnouncementSettings => {
      const previous = currentById.get(draft.id);
      const nextRunAt = draft.enabled
        ? previous?.enabled && previous.intervalMinutes === draft.intervalMinutes
          ? previous.nextRunAt ?? now + draft.intervalMinutes * 60_000
          : now + draft.intervalMinutes * 60_000
        : null;

      return {
        ...draft,
        updatedAt: now,
        nextRunAt,
        lastSentAt: previous?.lastSentAt ?? null,
        lastError: previous?.lastError ?? '',
      };
    });
    for (const existing of itemsSnapshot.docs) {
      if (!requestedIds.has(existing.id)) transaction.delete(existing.ref);
    }
    announcements.forEach((announcement, index) => {
      const existing = itemsSnapshot.docs.find((item) => item.id === announcement.id);
      transaction.set(
        itemsRef.doc(announcement.id),
        { ...(existing?.data() ?? {}), ...announcement, position: index },
        { merge: true },
      );
    });
    transaction.set(parentRef, { multiAnnouncementSchemaVersion: 1, updatedAt: now }, { merge: true });
    return announcements;
  });
}

function getBotToken(): string {
  return process.env.TELEGRAM_ANNOUNCEMENT_BOT_TOKEN?.trim() || '';
}

function validateSendSettings(settings: TelegramAnnouncementSettings): void {
  if (!getBotToken()) {
    throw new Error('Set TELEGRAM_ANNOUNCEMENT_BOT_TOKEN in the backend environment.');
  }
  if (!settings.destinations.length) {
    throw new Error('Select at least one saved Telegram group or channel destination for this announcement.');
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

async function sendToChat(
  settings: TelegramAnnouncementSettings,
  destination: TelegramAnnouncementDestination,
): Promise<void> {
  const topicFields = destination.topicId
    ? { message_thread_id: Number(destination.topicId) }
    : {};
  const image = settings.imageUrl.trim();
  if (!image) {
    await callTelegram(
      'sendMessage',
      JSON.stringify({
        chat_id: destination.chatId,
        text: settings.text,
        disable_web_page_preview: true,
        ...topicFields,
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
    form.set('chat_id', destination.chatId);
    if (destination.topicId) form.set('message_thread_id', destination.topicId);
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
      chat_id: destination.chatId,
      photo: image,
      caption: settings.text,
      ...topicFields,
    }),
    'application/json',
  );
}

export async function sendTelegramAnnouncement(settings: TelegramAnnouncementSettings): Promise<void> {
  validateSendSettings(settings);
  const results = await Promise.allSettled(
    settings.destinations.map((destination) => sendToChat(settings, destination)),
  );
  const failures = results.flatMap((result, index) => (
    result.status === 'rejected'
      ? [`${settings.destinations[index].chatId}: ${result.reason instanceof Error ? result.reason.message : 'Unknown Telegram send failure.'}`]
      : []
  ));
  if (failures.length) {
    throw new Error(`Could not deliver to all Telegram destinations. ${failures.join('; ')}`);
  }
}

async function updateAnnouncementStatus(
  id: string,
  update: Partial<Pick<TelegramAnnouncementSettings, 'lastSentAt' | 'nextRunAt' | 'lastError'>>,
): Promise<void> {
  const ref = announcementItems().doc(id);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return;
    transaction.set(ref, update, { merge: true });
  });
}

export async function sendTelegramAnnouncementNow(id: string): Promise<void> {
  const announcements = await getTelegramAnnouncementSettings();
  const settings = announcements.find((item) => item.id === id);
  if (!settings) {
    throw new Error('Select an announcement that has been saved before sending it.');
  }
  await sendTelegramAnnouncement(settings);
  const sentAt = Date.now();
  await updateAnnouncementStatus(id, {
    lastSentAt: sentAt,
    nextRunAt: settings.enabled ? sentAt + settings.intervalMinutes * 60_000 : null,
    lastError: '',
  });
}

interface ClaimedAnnouncement {
  id: string;
  lockId: string;
  settings: TelegramAnnouncementSettings;
}

async function claimDueAnnouncement(now: number, excludedIds: ReadonlySet<string>): Promise<ClaimedAnnouncement | null> {
  const items = await announcementItems().get();
  const orderedItems = [...items.docs].sort((left, right) => {
    const leftPosition = typeof left.data().position === 'number' ? left.data().position : 0;
    const rightPosition = typeof right.data().position === 'number' ? right.data().position : 0;
    return leftPosition - rightPosition || left.id.localeCompare(right.id);
  });

  for (const item of orderedItems) {
    if (excludedIds.has(item.id)) continue;
    const lockId = randomUUID();
    const claimed = await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(item.ref);
      if (!snapshot.exists) return null;
      const data = snapshot.data();
      const settings = normalizeAnnouncement({ ...data, id: snapshot.id }, 0);
      const lockUntil = typeof data?.lockUntil === 'number' ? data.lockUntil : 0;
      if (!settings.enabled || settings.nextRunAt === null || settings.nextRunAt > now || lockUntil > now) {
        return null;
      }

      transaction.set(item.ref, { lockId, lockUntil: now + 60_000 }, { merge: true });
      return settings;
    });
    if (claimed) return { id: item.id, lockId, settings: claimed };
  }
  return null;
}

async function updateClaimedAnnouncement(
  id: string,
  lockId: string,
  update: Partial<Pick<TelegramAnnouncementSettings, 'lastSentAt' | 'nextRunAt' | 'lastError'>>,
): Promise<void> {
  const ref = announcementItems().doc(id);
  await firestore.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.data()?.lockId !== lockId) return;
    transaction.set(ref, {
      ...update,
      lockId: null,
      lockUntil: null,
    }, { merge: true });
  });
}

export async function sendDueTelegramAnnouncement(now = Date.now()): Promise<boolean> {
  await migrateLegacyAnnouncement();
  const attemptedIds = new Set<string>();
  const errors: string[] = [];
  let sent = false;

  for (let attempt = 0; attempt < TELEGRAM_ANNOUNCEMENT_MAX_ITEMS; attempt += 1) {
    const claim = await claimDueAnnouncement(now, attemptedIds);
    if (!claim) break;
    attemptedIds.add(claim.id);

    try {
      await sendTelegramAnnouncement(claim.settings);
      const sentAt = Date.now();
      await updateClaimedAnnouncement(claim.id, claim.lockId, {
        lastSentAt: sentAt,
        nextRunAt: sentAt + claim.settings.intervalMinutes * 60_000,
        lastError: '',
      });
      console.info(`[Telegram Announcement] Scheduled post ${claim.id} sent.`);
      sent = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Telegram send failure.';
      await updateClaimedAnnouncement(claim.id, claim.lockId, { lastError: message });
      errors.push(`${claim.id}: ${message}`);
    }
  }

  if (errors.length) throw new Error(errors.join(' | '));
  return sent;
}

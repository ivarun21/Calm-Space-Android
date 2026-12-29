import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage } from '@/types/Message';
import { isConversationMessage } from '@/lib/chatConversationSafety';
import { isLockedText } from '@/lib/privateDataCrypto';
import { cachedSendState } from '@/lib/chatSendState';

// Chat turant khule isliye aakhri messages phone par cache rehte hain:
// chat khulte hi cache dikhta hai, server se taaza copy peeche se aakar
// mil jaati hai. Cache sirf apne account ke naam par hai, logout par
// saaf ho jaata hai, aur dusre account ko kabhi nahi dikhta.
export const CHAT_CACHE_LIMIT = 50;
const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// Total size limit (20 Dec 2026): per-chat 50 messages ke saath-saath
// kul conversations bhi bandhe hain — kitne bhi logo se chat ho,
// phone par sirf sabse taaza 30 conversations ka cache rehta hai,
// baaki apne aap saaf. Memory cache par bhi wahi limit hai.
export const CHAT_CACHE_MAX_CONVERSATIONS = 30;

export const chatCachePrefix = (accountId: string): string =>
  `chat.cache.v1.${accountId}.`;
export const chatCacheStorageKey = (accountId: string, contactId: string): string =>
  `${chatCachePrefix(accountId)}${contactId}`;

const memoryCache = new Map<string, ChatMessage[]>();
const memoryKey = (accountId: string, contactId: string) =>
  `${accountId}:${contactId}`;

function slim(message: ChatMessage): ChatMessage {
  return {
    id: message.id,
    sender_id: message.sender_id,
    receiver_id: message.receiver_id,
    sender_name: message.sender_name || 'User',
    sender_type: message.sender_type || 'STUDENT',
    message: message.message,
    created_at: message.created_at,
    is_read: Boolean(message.is_read),
    reply_to: message.reply_to ?? null,
    // Fail hua message cache mein bhi failed nishan ke saath:
    // chat dobara khule to woh bheja hua na lage, retry dikhe.
    ...(cachedSendState(message)
      ? { send_state: cachedSendState(message) }
      : {}),
  };
}

/** Sirf isi conversation ke sahi messages, purane se naye, aakhri 50. */
export function sanitizeCachedMessages(
  value: unknown,
  accountId: string,
  contactId: string,
  now: number = Date.now(),
): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const kept = value
    .filter((item): item is ChatMessage =>
      Boolean(item) && typeof item === 'object' &&
      typeof (item as ChatMessage).message === 'string' &&
      typeof (item as ChatMessage).created_at === 'string' &&
      Number.isFinite(Date.parse((item as ChatMessage).created_at)) &&
      now - Date.parse((item as ChatMessage).created_at) <= CACHE_MAX_AGE_MS &&
      isConversationMessage(item as ChatMessage, accountId, contactId))
    .filter(item => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
    .slice(-CHAT_CACHE_LIMIT)
    .map(slim);
  // Limit ke chakkar mein fail hua message cache se na gire:
  // woh retry ke liye hai, purana ho tab bhi rakho.
  const keptIds = new Set(kept.map(message => message.id));
  const failedKept = value
    .filter((item): item is ChatMessage =>
      Boolean(item) && typeof item === 'object' &&
      (item as ChatMessage).send_state === 'failed' &&
      typeof (item as ChatMessage).message === 'string' &&
      typeof (item as ChatMessage).created_at === 'string' &&
      Number.isFinite(Date.parse((item as ChatMessage).created_at)) &&
      now - Date.parse((item as ChatMessage).created_at) <= CACHE_MAX_AGE_MS &&
      isConversationMessage(item as ChatMessage, accountId, contactId) &&
      !keptIds.has((item as ChatMessage).id))
    .filter(item => {
      if (keptIds.has(item.id)) return false;
      keptIds.add(item.id);
      return true;
    })
    .map(slim);
  return [...kept, ...failedKept]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** Memory cache: chat khulte hi bina wait kiye milta hai. */
export function peekCachedMessages(
  accountId: string,
  contactId: string,
): ChatMessage[] {
  return memoryCache.get(memoryKey(accountId, contactId)) ?? [];
}

export async function loadCachedMessages(
  accountId: string,
  contactId: string,
): Promise<ChatMessage[]> {
  const inMemory = peekCachedMessages(accountId, contactId);
  if (inMemory.length > 0) return inMemory;
  try {
    const raw = await AsyncStorage.getItem(
      chatCacheStorageKey(accountId, contactId));
    if (!raw) return [];
    const parsed = sanitizeCachedMessages(
      JSON.parse(raw), accountId, contactId);
    if (parsed.length > 0) {
      memoryCache.set(memoryKey(accountId, contactId), parsed);
    }
    return parsed;
  } catch {
    return [];
  }
}

// Phone par likhna send wale frame se bahar: ek chat ke lagataar
// save ek ho jaate hain, sirf aakhri copy likhti hai. Memory cache
// upar turant bhar jaata hai, isliye chat khulna slow nahi hota.
const pendingPersists = new Map<string, ReturnType<typeof setTimeout>>();
function schedulePersist(
  accountId: string,
  contactId: string,
  clean: ChatMessage[],
): void {
  const key = memoryKey(accountId, contactId);
  const pending = pendingPersists.get(key);
  if (pending) clearTimeout(pending);
  pendingPersists.set(key, setTimeout(() => {
    pendingPersists.delete(key);
    void AsyncStorage.setItem(
      chatCacheStorageKey(accountId, contactId),
      JSON.stringify(clean),
    ).catch(() => undefined);
  }, 300));
}
function cancelPersist(accountId: string, contactId?: string): void {
  for (const [key, timer] of pendingPersists) {
    if (key === memoryKey(accountId, contactId ?? '')
        || (!contactId && key.startsWith(`${accountId}:`))) {
      clearTimeout(timer);
      pendingPersists.delete(key);
    }
  }
}

export function saveCachedMessages(
  accountId: string,
  contactId: string,
  messages: readonly ChatMessage[],
): void {
  const key = memoryKey(accountId, contactId);
  // "Private" sirf band haalat ka placeholder hai. Cache mein
  // asal text pehle se ho to use "Private" se overwrite mat
  // karo, warna key khulne ke baad bhi chat band dikhti rahegi.
  const previousById = new Map(
    (memoryCache.get(key) ?? []).map(message => [message.id, message]),
  );
  const withOriginal = messages.map(message => {
    const previous = previousById.get(message.id);
    if (isLockedText(message.message) && previous
        && !isLockedText(previous.message)) {
      return { ...message, message: previous.message };
    }
    return message;
  });
  // Jo ab bhi "Private" hai woh cache me jaaye hi nahi: key
  // khulne ke baad wahi placeholder asal chat ki jagah dikhta
  // rehta tha. Asal text aate hi wohi message cache ho jayega.
  // Inbox se cache bharne par fail hua message mit na jaye:
  // nayi list mein woh na ho tab bhi purana failed rakho.
  // Wahi id nayi list mein pakki hokar aa gayi ho to nayi hi
  // rahegi, failed wali copy nahi.
  const incomingIds = new Set(messages.map(message => message.id));
  const keptFailed = (memoryCache.get(key) ?? []).filter(message =>
    message.send_state === 'failed' && !incomingIds.has(message.id));
  const clean = sanitizeCachedMessages(
    [...withOriginal, ...keptFailed]
      .filter(message => !isLockedText(message.message)),
    accountId, contactId);
  if (clean.length === 0) return;
  // Re-insert so Map order = least-recently-saved first, then trim
  // this account's memory cache to the conversation limit.
  memoryCache.delete(key);
  memoryCache.set(key, clean);
  const ownKeys = [...memoryCache.keys()]
    .filter((k) => k.startsWith(`${accountId}:`));
  for (const stale of ownKeys.slice(0, Math.max(0, ownKeys.length - CHAT_CACHE_MAX_CONVERSATIONS))) {
    memoryCache.delete(stale);
  }
  schedulePersist(accountId, contactId, clean);
}

/** Inbox ke paas pehle se aaye messages se har chat ka cache bhar do,
 *  taaki pehli baar chat kholne par bhi turant dikhe. */
export function seedChatCacheFromInbox(
  accountId: string,
  messages: readonly ChatMessage[],
): void {
  const byContact = new Map<string, ChatMessage[]>();
  for (const message of messages) {
    const contactId = message.sender_id === accountId
      ? message.receiver_id : message.sender_id;
    if (!contactId || contactId === accountId) continue;
    const list = byContact.get(contactId) ?? [];
    list.push(message);
    byContact.set(contactId, list);
  }
  byContact.forEach((list, contactId) => {
    saveCachedMessages(accountId, contactId, list);
  });
}

export async function clearCachedConversation(
  accountId: string,
  contactId: string,
): Promise<void> {
  cancelPersist(accountId, contactId);
  memoryCache.delete(memoryKey(accountId, contactId));
  try {
    await AsyncStorage.removeItem(chatCacheStorageKey(accountId, contactId));
  } catch {
    // Cache saaf na ho to bhi chat clear ka cutoff messages chhupata hai.
  }
}

/** Logout par is account ka saara chat cache phone se hata do. */
export async function clearChatCacheForUser(accountId: string): Promise<void> {
  cancelPersist(accountId);
  for (const key of [...memoryCache.keys()]) {
    if (key.startsWith(`${accountId}:`)) memoryCache.delete(key);
  }
  try {
    const keys = (await AsyncStorage.getAllKeys())
      .filter(key => key.startsWith(chatCachePrefix(accountId)));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  } catch {
    // Best effort: cache account ke naam par hai, dusra account
    // use padh hi nahi sakta.
  }
}

/**
 * Phone par rakha chat cache limit mein rakho: expired (30 din se
 * purani) conversations hatao aur sirf sabse taaza
 * CHAT_CACHE_MAX_CONVERSATIONS rakho. App maintenance se chalta hai
 * (lib/appMaintenance.ts), din mein ek baar se zyada nahi.
 * Returns kitni conversations hatayi gayin.
 */
export async function pruneChatCacheForUser(
  accountId: string,
  now: number = Date.now(),
): Promise<number> {
  try {
    const prefix = chatCachePrefix(accountId);
    const keys = (await AsyncStorage.getAllKeys())
      .filter((key) => key.startsWith(prefix));
    if (keys.length === 0) return 0;
    const pairs = await AsyncStorage.multiGet(keys);
    const entries = pairs.map(([key, raw]) => {
      let latest = 0;
      try {
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const at = Date.parse(
              (item as ChatMessage)?.created_at ?? '');
            if (Number.isFinite(at) && at > latest) latest = at;
          }
        }
      } catch {
        latest = 0; // kharab cache = hatane layak
      }
      return { key, latest };
    });
    const keep = new Set(
      entries
        .filter((entry) => now - entry.latest <= CACHE_MAX_AGE_MS)
        .sort((a, b) => b.latest - a.latest)
        .slice(0, CHAT_CACHE_MAX_CONVERSATIONS)
        .map((entry) => entry.key),
    );
    const remove = entries
      .filter((entry) => !keep.has(entry.key))
      .map((entry) => entry.key);
    if (remove.length > 0) {
      await AsyncStorage.multiRemove(remove);
      for (const key of remove) {
        memoryCache.delete(
          `${accountId}:${key.slice(prefix.length)}`);
      }
    }
    return remove.length;
  } catch {
    return 0;
  }
}

// Ek-ek message delete account-level hai: Android par delete karo to
// usi account ke iPhone/dusre phone par bhi woh message gayab ho.
// Dusre bande ki copy nahi mit-ti (messages table shared hai), isliye
// server par sirf tombstone rakha hai: message_deletes.
// Table live na ho / offline ho to phone wali copy chalti hai aur
// server sync peeche retry hota rehta hai; error chup nahi rehta.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { ensureSession } from '@/lib/ensureSession';

export const deletedMessagesStorageKey = (ownerId: string): string =>
  `chat.deletedMessages.v1.${ownerId}`;

export function parseDeletedMessageIds(value: string | null): Set<string> {
  if (!value) return new Set();
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter(
      (id): id is string => typeof id === 'string' && id.length > 0));
  } catch { return new Set(); }
}

export function mergeDeletedMessageIds(
  local: ReadonlySet<string>,
  remote: ReadonlySet<string>,
): Set<string> {
  return new Set([...local, ...remote]);
}

export function filterDeletedMessages<T extends { id: string }>(
  messages: readonly T[],
  deletedIds: ReadonlySet<string>,
): T[] {
  if (!deletedIds.size) return [...messages];
  return messages.filter((message) => !deletedIds.has(message.id));
}

async function loadLocal(ownerId: string): Promise<Set<string>> {
  try {
    return parseDeletedMessageIds(
      await AsyncStorage.getItem(deletedMessagesStorageKey(ownerId)));
  } catch { return new Set(); }
}

async function saveLocal(ownerId: string, ids: ReadonlySet<string>): Promise<void> {
  try {
    await AsyncStorage.setItem(
      deletedMessagesStorageKey(ownerId), JSON.stringify([...ids].slice(-2000)));
  } catch { /* phone copy best effort hai, server asal hai */ }
}

const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

async function pushDeletes(
  ownerId: string,
  rows: readonly { messageId: string; partnerId: string | null }[],
): Promise<boolean> {
  if (!rows.length) return true;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await ensureSession(ownerId);
      const { error } = await supabase.from('message_deletes').upsert(
        rows.map(({ messageId, partnerId }) => ({
          owner_id: ownerId,
          message_id: messageId,
          partner_id: partnerId,
          deleted_at: new Date().toISOString(),
        })), { onConflict: 'owner_id,message_id' });
      if (!error) return true;
    } catch { /* neeche retry hai */ }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  return false;
}

function scheduleRetry(ownerId: string, messageId: string, partnerId: string | null) {
  const key = `${ownerId}:${messageId}`;
  if (retryTimers.has(key)) return;
  const timer = setTimeout(() => {
    retryTimers.delete(key);
    void pushDeletes(ownerId, [{ messageId, partnerId }]).then((ok) => {
      if (!ok) scheduleRetry(ownerId, messageId, partnerId);
    });
  }, 15000);
  retryTimers.set(key, timer);
}

/** Local + server tombstone merge; jo phone par naya hai server bhej do. */
export async function fetchDeletedMessageIds(ownerId: string): Promise<Set<string>> {
  const local = await loadLocal(ownerId);
  try {
    const { data, error } = await supabase.from('message_deletes')
      .select('message_id').eq('owner_id', ownerId).limit(2000);
    if (error || !data) return local;
    const remote = new Set<string>(
      (data as { message_id: string }[])
        .map((row) => row.message_id)
        .filter((id) => typeof id === 'string' && id.length > 0));
    const merged = mergeDeletedMessageIds(local, remote);
    await saveLocal(ownerId, merged);
    const localOnly = [...local].filter((id) => !remote.has(id));
    if (localOnly.length) {
      void pushDeletes(ownerId,
        localOnly.map((messageId) => ({ messageId, partnerId: null })));
    }
    return merged;
  } catch { return local; }
}

/** Delete: pehle phone, phir account (sab device). Server fail ho to
 *  peeche retry chalta rehta hai; return batata hai server pakka hua ya nahi. */
export async function saveMessageDelete(
  ownerId: string,
  partnerId: string | null,
  messageId: string,
): Promise<boolean> {
  const local = await loadLocal(ownerId);
  local.add(messageId);
  await saveLocal(ownerId, local);
  const ok = await pushDeletes(ownerId, [{ messageId, partnerId }]);
  if (!ok) scheduleRetry(ownerId, messageId, partnerId);
  return ok;
}

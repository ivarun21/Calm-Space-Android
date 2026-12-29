// Journal + gratitude server sync (owner-only tables).
// Local storage stays the offline copy; every save also goes to
// journal_entries / gratitude_entries so the data reaches the
// database and follows the account to a new phone. Rows are
// private: RLS lets only the owner read or write them.
import { supabase } from '@/lib/supabase';
import {
  decryptForSelfUser,
  encryptForSelfUser,
  isEncrypted,
  isLockedText,
} from '@/lib/privateData';
import { logger } from '@/lib/logger';
import {
  mergeGratitudeEntries as mergeGratitudeEntriesRaw,
  type GratitudeEntry,
  type JournalEntry,
} from '@/lib/journalEntries';

// A LOCKED_TEXT entry is only a placeholder for ciphertext this
// device could not open (e.g. after a password reset). It must
// never be merged, saved locally or pushed back: doing so would
// overwrite the real ciphertext on the server with the placeholder
// and destroy the entry for good.
const isLockedJournal = (entry: JournalEntry): boolean =>
  isLockedText(entry.text);
const hasLockedItem = (entry: GratitudeEntry): boolean =>
  entry.items.some((item) => isLockedText(item));

export interface JournalRow {
  user_id: string;
  entry_date: string;
  text: string;
  // Purani table mein content NOT NULL hai; dono bhejo taaki save
  // migration se pehle bhi chal jaye.
  content: string;
  updated_at: string;
}

export interface GratitudeRow {
  user_id: string;
  entry_date: string;
  items: string[];
  updated_at: string;
}

export const toJournalRow = (userId: string, entry: JournalEntry): JournalRow => ({
  user_id: userId,
  entry_date: entry.date,
  text: entry.text,
  content: entry.text,
  updated_at: entry.updatedAt,
});

export const fromJournalRow = (row: Partial<JournalRow>): JournalEntry | null => {
  const text = typeof row.text === 'string' && row.text.trim()
    ? row.text
    : (typeof row.content === 'string' ? row.content : '');
  return typeof row.entry_date === 'string' && text.trim()
    ? {
        date: row.entry_date.slice(0, 10),
        text,
        updatedAt: typeof row.updated_at === 'string'
          ? row.updated_at : `${row.entry_date.slice(0, 10)}T00:00:00.000Z`,
      }
    : null;
};

export const toGratitudeRow = (userId: string, entry: GratitudeEntry): GratitudeRow => ({
  user_id: userId,
  entry_date: entry.date,
  items: entry.items,
  updated_at: entry.timestamp,
});

export const fromGratitudeRow = (row: Partial<GratitudeRow>): GratitudeEntry | null =>
  typeof row.entry_date === 'string' && Array.isArray(row.items) &&
  row.items.some((i) => typeof i === 'string' && i.trim())
    ? {
        id: `gratitude-${row.entry_date.slice(0, 10)}`,
        date: row.entry_date.slice(0, 10),
        items: row.items.filter((i): i is string => typeof i === 'string' && !!i.trim()),
        timestamp: typeof row.updated_at === 'string'
          ? row.updated_at : `${row.entry_date.slice(0, 10)}T00:00:00.000Z`,
      }
    : null;

/**
 * Newer copy of a day wins; nothing real is dropped from either
 * side. Locked placeholders are excluded entirely: a real copy on
 * either side wins, and when both sides are locked the day is left
 * out so the server ciphertext stays untouched (and the placeholder
 * is never written to local storage by callers saving this merge).
 */
export function mergeJournalEntries(
  local: readonly JournalEntry[],
  remote: readonly JournalEntry[],
  knownRemote?: Readonly<Record<string, string>>,
): JournalEntry[] {
  const remoteDates = new Set(remote.map((e) => e.date));
  const byDate = new Map<string, JournalEntry>();
  for (const entry of [...remote, ...local]) {
    // Dusre phone par delete: pehle server par thi, ab nahi hai,
    // aur local copy usse nayi nahi hai to wapas mat lao.
    if (knownRemote?.[entry.date] && !remoteDates.has(entry.date) &&
        entry.updatedAt <= knownRemote[entry.date]) continue;
    if (isLockedJournal(entry)) continue;
    const existing = byDate.get(entry.date);
    if (!existing || entry.updatedAt >= existing.updatedAt) byDate.set(entry.date, entry);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Gratitude merge with locked placeholders stripped, so a merged
 * result can be saved locally and pushed without ever replacing
 * unreadable server items with the placeholder text. An entry left
 * with no real items is dropped from the merge (its server row is
 * not deleted or overwritten by this).
 */
export function mergeGratitudeEntries(
  a: readonly GratitudeEntry[],
  b: readonly GratitudeEntry[],
  knownRemote?: Readonly<Record<string, string>>,
): GratitudeEntry[] {
  const remoteDates = new Set(b.map((e) => e.date));
  a = a.filter((entry) => !(knownRemote?.[entry.date] &&
    !remoteDates.has(entry.date) && entry.timestamp <= knownRemote[entry.date]));
  const stripLocked = (entries: readonly GratitudeEntry[]): GratitudeEntry[] =>
    entries
      .map((entry) => ({
        ...entry,
        items: entry.items.filter((item) => !isLockedText(item)),
      }))
      .filter((entry) => entry.items.some((item) => item.trim()));
  return mergeGratitudeEntriesRaw(stripLocked(a), stripLocked(b));
}

type Client = typeof supabase;

/**
 * Fetch own journal + gratitude rows. Throws on any failure: an
 * error must never look like "no remote entries", or callers would
 * push stale local copies over newer server ones.
 */
export async function fetchRemoteJournal(
  userId: string,
  client: Client = supabase,
): Promise<{ journal: JournalEntry[]; gratitude: GratitudeEntry[] }> {
  const [journal, gratitude] = await Promise.all([
    client.from('journal_entries')
      .select('user_id, entry_date, text, content, updated_at')
      .eq('user_id', userId).order('entry_date', { ascending: false }).limit(1000),
    client.from('gratitude_entries')
      .select('user_id, entry_date, items, updated_at')
      .eq('user_id', userId).order('entry_date', { ascending: false }).limit(1000),
  ]);
  if (journal.error) throw journal.error;
  if (gratitude.error) throw gratitude.error;
  const journalEntries = (journal.data ?? [])
    .map((r: Partial<JournalRow>) => fromJournalRow(r))
    .filter((e): e is JournalEntry => !!e);
  const gratitudeEntries = (gratitude.data ?? [])
    .map((r: Partial<GratitudeRow>) => fromGratitudeRow(r))
    .filter((e): e is GratitudeEntry => !!e);
  // Database mein sirf ciphertext: aate hue decrypt, purana plain
  // mile to use encrypt karke wapas bhej do (login migration).
  const plainJournal = journalEntries.filter((e) => !isEncrypted(e.text));
  const plainGratitude = gratitudeEntries.filter(
    (e) => e.items.some((i) => !isEncrypted(i)),
  );
  const decryptedJournal = await Promise.all(journalEntries.map(async (e) => ({
    ...e,
    text: await decryptForSelfUser(userId, e.text),
  })));
  const decryptedGratitude = await Promise.all(gratitudeEntries.map(async (e) => ({
    ...e,
    items: await Promise.all(e.items.map((i) => decryptForSelfUser(userId, i))),
  })));
  if (plainJournal.length || plainGratitude.length) {
    void pushJournalEntries(
      userId,
      decryptedJournal.filter((e) => plainJournal.some((p) => p.date === e.date)),
      decryptedGratitude.filter((e) => plainGratitude.some((p) => p.date === e.date)),
      client,
    );
  }
  return { journal: decryptedJournal, gratitude: decryptedGratitude };
}

/** Push every local entry up (first sync uploads the device copy). */
export async function pushJournalEntries(
  userId: string,
  journal: readonly JournalEntry[],
  gratitude: readonly GratitudeEntry[],
  client: Client = supabase,
): Promise<void> {
  try {
    // Locked placeholders never go back up (see merge note above).
    // Local entries are plaintext, so always encrypt: user text that
    // merely starts with the ciphertext prefix stays readable.
    const realJournal = journal.filter((e) => e.text.trim() && !isLockedJournal(e));
    if (realJournal.length) {
      const rows = await Promise.all(realJournal.map(async (e) => toJournalRow(userId, {
        ...e,
        text: await encryptForSelfUser(userId, e.text),
      })));
      const { error } = await client.from('journal_entries').upsert(
        rows,
        { onConflict: 'user_id,entry_date' },
      );
      if (error) logger.warn('Journal sync failed', error.code ?? 'unknown');
    }
    // Never push a blank entry in a bulk push: it would wipe that
    // day on the server (explicit clearing goes through
    // syncGratitudeDay). Entries holding a locked placeholder are
    // skipped whole so their server row keeps its real ciphertext.
    const nonEmptyGratitude = gratitude.filter(
      (e) => e.items.some((i) => i.trim()) && !hasLockedItem(e),
    );
    if (nonEmptyGratitude.length) {
      const rows = await Promise.all(nonEmptyGratitude.map(async (e) => toGratitudeRow(userId, {
        ...e,
        items: await Promise.all(e.items.map((i) => encryptForSelfUser(userId, i))),
      })));
      const { error } = await client.from('gratitude_entries').upsert(
        rows,
        { onConflict: 'user_id,entry_date' },
      );
      if (error) logger.warn('Gratitude sync failed', error.code ?? 'unknown');
    }
  } catch {
    logger.warn('Journal sync failed', 'network');
  }
}

/** One day changed: upsert it, or delete the row when cleared. */
export async function syncJournalDay(
  userId: string,
  date: string,
  text: string,
  client: Client = supabase,
): Promise<void> {
  // Saving the locked placeholder would overwrite the real
  // ciphertext; leave the server row exactly as it is.
  if (isLockedText(text)) return;
  try {
    if (!text.trim()) {
      await client.from('journal_entries').delete()
        .eq('user_id', userId).eq('entry_date', date);
      return;
    }
    const cipher = await encryptForSelfUser(userId, text);
    const { error } = await client.from('journal_entries').upsert(
      [toJournalRow(userId, { date, text: cipher, updatedAt: new Date().toISOString() })],
      { onConflict: 'user_id,entry_date' },
    );
    if (error) logger.warn('Journal sync failed', error.code ?? 'unknown');
  } catch {
    logger.warn('Journal sync failed', 'network');
  }
}

export async function syncGratitudeDay(
  userId: string,
  entry: GratitudeEntry,
  client: Client = supabase,
): Promise<void> {
  // An entry holding a locked placeholder must not overwrite the
  // server row (and must not delete it either).
  if (hasLockedItem(entry)) return;
  try {
    // Explicit clear: saving a blank day deletes that day's server
    // row, mirroring syncJournalDay. Screens guard accidental blank
    // saves before calling this; bulk push never deletes.
    if (!entry.items.some((i) => i.trim())) {
      const { error } = await client.from('gratitude_entries').delete()
        .eq('user_id', userId).eq('entry_date', entry.date);
      if (error) logger.warn('Gratitude sync failed', error.code ?? 'unknown');
      return;
    }
    const encryptedEntry = {
      ...entry,
      items: await Promise.all(entry.items.map((i) => encryptForSelfUser(userId, i))),
    };
    const { error } = await client.from('gratitude_entries').upsert(
      [toGratitudeRow(userId, encryptedEntry)],
      { onConflict: 'user_id,entry_date' },
    );
    if (error) logger.warn('Gratitude sync failed', error.code ?? 'unknown');
  } catch {
    logger.warn('Gratitude sync failed', 'network');
  }
}


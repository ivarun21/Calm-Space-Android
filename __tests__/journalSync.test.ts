import {
  fetchRemoteJournal, fromGratitudeRow, fromJournalRow, mergeGratitudeEntries,
  mergeJournalEntries, pushJournalEntries, syncGratitudeDay, syncJournalDay,
  toGratitudeRow, toJournalRow,
} from '@/lib/journalSync';
import { LOCKED_TEXT } from '@/lib/privateDataCrypto';

/** Minimal supabase-shaped fake: chainable, thenable query builder. */
function fakeClient(results: Record<string, { data: unknown; error: unknown }>) {
  const upserts: { table: string; rows: unknown }[] = [];
  const deletes: string[] = [];
  const client = {
    from(table: string) {
      const chain: Record<string, unknown> = {
        select: () => chain, eq: () => chain, order: () => chain,
        limit: () => chain,
        delete: () => { deletes.push(table); return chain; },
        upsert: (rows: unknown) => {
          upserts.push({ table, rows });
          return Promise.resolve({ error: null });
        },
        then: (resolve: (v: unknown) => void) =>
          resolve(results[table] ?? { data: [], error: null }),
      };
      return chain;
    },
  };
  return { client: client as never, upserts, deletes };
}

describe('journal server sync mapping', () => {
  it('maps journal entries to owner rows and back', () => {
    const row = toJournalRow('u1', {
      date: '2026-12-16', text: 'aaj ka din', updatedAt: '2026-12-16T10:00:00.000Z',
    });
    expect(row).toEqual({
      user_id: 'u1', entry_date: '2026-12-16', text: 'aaj ka din',
      content: 'aaj ka din', updated_at: '2026-12-16T10:00:00.000Z',
    });
    expect(fromJournalRow(row)?.text).toBe('aaj ka din');
    expect(fromJournalRow({ entry_date: '2026-12-16', text: '  ' })).toBeNull();
  });

  it('maps gratitude entries to owner rows and back', () => {
    const row = toGratitudeRow('u1', {
      id: 'g', date: '2026-12-16', items: ['Family'],
      timestamp: '2026-12-16T10:00:00.000Z',
    });
    expect(row.items).toEqual(['Family']);
    expect(fromGratitudeRow(row)?.items).toEqual(['Family']);
    expect(fromGratitudeRow({ entry_date: '2026-12-16', items: [] })).toBeNull();
  });

  it('newer copy of a day wins, nothing dropped', () => {
    const local = [{ date: '2026-12-16', text: 'new', updatedAt: '2026-12-16T12:00:00.000Z' }];
    const remote = [
      { date: '2026-12-16', text: 'old', updatedAt: '2026-12-16T09:00:00.000Z' },
      { date: '2026-12-15', text: 'kal', updatedAt: '2026-12-15T09:00:00.000Z' },
    ];
    const merged = mergeJournalEntries(local, remote);
    expect(merged.map((e) => e.text)).toEqual(['new', 'kal']);
  });

  it('fetch failure throws instead of looking like no remote entries', async () => {
    const journalErr = fakeClient({
      journal_entries: { data: null, error: new Error('offline') },
    });
    await expect(fetchRemoteJournal('u1', journalErr.client)).rejects.toThrow('offline');
    const gratitudeErr = fakeClient({
      gratitude_entries: { data: null, error: new Error('rls') },
    });
    await expect(fetchRemoteJournal('u1', gratitudeErr.client)).rejects.toThrow('rls');
  });

  it('blank gratitude never upserts over an existing server entry', async () => {
    const { client, upserts } = fakeClient({});
    await syncGratitudeDay('u1', {
      id: 'g', date: '2026-12-16', items: ['', '  '],
      timestamp: '2026-12-16T10:00:00.000Z',
    }, client);
    await pushJournalEntries('u1', [], [{
      id: 'g', date: '2026-12-16', items: [],
      timestamp: '2026-12-16T10:00:00.000Z',
    }], client);
    expect(upserts).toEqual([]);
  });

  it('locked placeholders never win a merge or reach local save', () => {
    const locked = [{ date: '2026-12-16', text: LOCKED_TEXT, updatedAt: '2026-12-16T12:00:00.000Z' }];
    const real = [{ date: '2026-12-16', text: 'asli entry', updatedAt: '2026-12-16T09:00:00.000Z' }];
    expect(mergeJournalEntries(locked, real).map((e) => e.text)).toEqual(['asli entry']);
    expect(mergeJournalEntries(real, locked).map((e) => e.text)).toEqual(['asli entry']);
    expect(mergeJournalEntries(locked, locked)).toEqual([]);
    const gratitude = mergeGratitudeEntries(
      [{ id: 'a', date: '2026-12-16', items: [LOCKED_TEXT, 'Family'], timestamp: '2026-12-16T09:00:00.000Z' }],
      [{ id: 'b', date: '2026-12-15', items: [LOCKED_TEXT], timestamp: '2026-12-15T09:00:00.000Z' }],
    );
    expect(gratitude).toHaveLength(1);
    expect(gratitude[0].items).toEqual(['Family']);
  });

  it('locked entries are never pushed or saved over server ciphertext', async () => {
    const { client, upserts, deletes } = fakeClient({});
    await pushJournalEntries('u1',
      [{ date: '2026-12-16', text: LOCKED_TEXT, updatedAt: '2026-12-16T12:00:00.000Z' }],
      [{ id: 'g', date: '2026-12-16', items: [LOCKED_TEXT, 'Family'], timestamp: '2026-12-16T12:00:00.000Z' }],
      client);
    await syncJournalDay('u1', '2026-12-16', LOCKED_TEXT, client);
    await syncGratitudeDay('u1',
      { id: 'g', date: '2026-12-16', items: [LOCKED_TEXT], timestamp: '2026-12-16T12:00:00.000Z' },
      client);
    expect(upserts).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it('blank gratitude save deletes that day on the server', async () => {
    const { client, upserts, deletes } = fakeClient({});
    await syncGratitudeDay('u1', {
      id: 'g', date: '2026-12-16', items: ['', '  '],
      timestamp: '2026-12-16T10:00:00.000Z',
    }, client);
    expect(upserts).toEqual([]);
    expect(deletes).toEqual(['gratitude_entries']);
  });
});

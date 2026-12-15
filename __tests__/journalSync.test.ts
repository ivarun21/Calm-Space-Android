import {
  fromGratitudeRow, fromJournalRow, mergeJournalEntries,
  toGratitudeRow, toJournalRow,
} from '@/lib/journalSync';

describe('journal server sync mapping', () => {
  it('maps journal entries to owner rows and back', () => {
    const row = toJournalRow('u1', {
      date: '2026-12-16', text: 'aaj ka din', updatedAt: '2026-12-16T10:00:00.000Z',
    });
    expect(row).toEqual({
      user_id: 'u1', entry_date: '2026-12-16', text: 'aaj ka din',
      updated_at: '2026-12-16T10:00:00.000Z',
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
});

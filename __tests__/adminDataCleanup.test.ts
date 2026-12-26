import {
  CLEANUP_CATEGORIES, cleanupCutoffIso, runDataCleanup,
} from '@/lib/adminDataCleanup';

const byKey = (key: string) =>
  CLEANUP_CATEGORIES.find((c) => c.key === key)!;

describe('cleanup categories', () => {
  it('never includes private content', () => {
    const tables = CLEANUP_CATEGORIES.map((c) => c.table);
    for (const privateTable of [
      'messages', 'journal_entries', 'mood_entries',
      'gratitude_entries', 'book_request',
    ]) {
      expect(tables).not.toContain(privateTable);
    }
  });

  it('cutoff is older-than-days before now', () => {
    const now = new Date('2026-12-20T00:00:00Z');
    expect(cleanupCutoffIso(30, now)).toBe('2026-11-20T00:00:00.000Z');
  });
});

describe('runDataCleanup', () => {
  it('uses the RPC when it is live', async () => {
    const client = { rpc: jest.fn(async () => ({ data: 7, error: null })) };
    await expect(runDataCleanup(byKey('sos_locations'), 7, client))
      .resolves.toEqual({ ok: true, deletedCount: 7, via: 'rpc' });
    expect(client.rpc).toHaveBeenCalledWith('admin_cleanup_data', {
      p_category: 'sos_locations', p_older_than_days: 30,
    });
  });

  it('reports not-switched-on for RPC-only categories before migration', async () => {
    const client = {
      rpc: jest.fn(async () => ({
        data: null, error: { code: 'PGRST202', message: 'not found' },
      })),
    };
    const result = await runDataCleanup(byKey('sos_locations'), 5, client);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.notSwitchedOn).toBe(true);
  });

  it('falls back to verified direct delete for help messages', async () => {
    const chain: any = {
      delete: jest.fn(() => chain),
      lt: jest.fn(() => chain),
      select: jest.fn(async () => ({ data: [{ id: 'a' }, { id: 'b' }], error: null })),
    };
    const client = {
      rpc: jest.fn(async () => ({
        data: null, error: { code: 'PGRST202', message: 'not found' },
      })),
      from: jest.fn(() => chain),
    };
    await expect(runDataCleanup(byKey('help_messages'), 2, client))
      .resolves.toEqual({ ok: true, deletedCount: 2, via: 'direct' });
    expect(client.from).toHaveBeenCalledWith('help');
  });

  it('never fakes success when direct delete removes nothing', async () => {
    const chain: any = {
      delete: jest.fn(() => chain),
      lt: jest.fn(() => chain),
      select: jest.fn(async () => ({ data: [], error: null })),
    };
    const client = {
      rpc: jest.fn(async () => ({
        data: null, error: { code: 'PGRST202', message: 'not found' },
      })),
      from: jest.fn(() => chain),
    };
    const result = await runDataCleanup(byKey('announcements'), 4, client);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.notSwitchedOn).toBe(true);
  });

  it('activity logs keep their dedicated one-month RPC', async () => {
    const client = { rpc: jest.fn(async () => ({ data: 3, error: null })) };
    await expect(runDataCleanup(byKey('activity_logs'), 3, client))
      .resolves.toEqual({ ok: true, deletedCount: 3, via: 'rpc' });
    expect(client.rpc).toHaveBeenCalledWith(
      'admin_delete_old_activity_logs',
      { p_from: null, p_to: null, p_user_id: null },
    );
  });
});

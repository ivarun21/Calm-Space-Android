// Professional batch: no request hangs forever, queries fail fast
// and refresh on foreground, booking explains offline at once, and
// a local reminder fires about an hour before each session.
import * as fs from 'fs';
import * as path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

import {
  REQUEST_TIMEOUT_MS,
  createTimeoutFetch,
  isStorageRequestUrl,
} from '@/lib/fetchTimeout';
import { planSessionReminders } from '@/lib/sessionReminders';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('fetch timeout', () => {
  it('exempts storage uploads/downloads, bounds everything else', () => {
    expect(isStorageRequestUrl('https://x.supabase.co/storage/v1/object/a/b.mp4')).toBe(true);
    expect(isStorageRequestUrl('https://x.supabase.co/rest/v1/profiles')).toBe(false);
    expect(isStorageRequestUrl('https://x.supabase.co/auth/v1/token')).toBe(false);
    expect(REQUEST_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);
  });

  it('aborts a hung request instead of waiting forever', async () => {
    const hung = (_input: never, init?: { signal?: AbortSignal | null }) =>
      new Promise<never>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const wrapped = createTimeoutFetch(hung as never, 20);
    await expect(
      (wrapped as (u: string) => Promise<unknown>)('https://x/rest/v1/profiles'),
    ).rejects.toThrow('aborted');
  });

  it('never aborts a storage request', async () => {
    let sawSignal = false;
    const slow = (_input: never, init?: { signal?: AbortSignal | null }) => {
      sawSignal = Boolean(init?.signal);
      return new Promise((resolve) => setTimeout(() => resolve('done'), 40));
    };
    const wrapped = createTimeoutFetch(slow as never, 10);
    await expect(
      (wrapped as (u: string) => Promise<unknown>)(
        'https://x/storage/v1/object/community/a.mp4',
      ),
    ).resolves.toBe('done');
    expect(sawSignal).toBe(false);
  });

  it('is wired into the Supabase client', () => {
    const client = read('src/services/supabase/client.ts');
    expect(client).toContain('createTimeoutFetch(fetch)');
  });
});

describe('query defaults', () => {
  it('khud dobara try karta hai, fresh data reuse, foreground refresh', () => {
    const provider = read('src/providers/QueryProvider.tsx');
    expect(provider).toContain('retry: true');
    expect(provider).toContain('staleTime: 15_000');
    expect(provider).toContain('focusManager.setFocused');
  });
});

describe('offline booking guard', () => {
  it('explains offline immediately instead of a doomed request', () => {
    const booking = read('src/features/student/hooks/useStudentBooking.ts');
    expect(booking).toContain('isOnlineNow()');
    expect(booking).toContain('No internet connection. Check your connection and try again.');
    const status = read('lib/networkStatus.ts');
    expect(status).toContain('export function isOnlineNow()');
  });
});

describe('session reminder planner', () => {
  const now = new Date(2026, 11, 20, 10, 0, 0);
  const row = (over: Record<string, unknown>) => ({
    id: 'b1',
    session_date: '2026-12-20',
    session_time: '14:00:00',
    status: 'approved',
    ...over,
  });

  it('fires one hour before an approved session', () => {
    const planned = planSessionReminders([row({})], now);
    expect(planned).toHaveLength(1);
    expect(planned[0].fireAt.getHours()).toBe(13);
    expect(planned[0].soon).toBe(false);
  });

  it('reminds soon when the session is under an hour away', () => {
    const planned = planSessionReminders([row({ session_time: '10:40:00' })], now);
    expect(planned).toHaveLength(1);
    expect(planned[0].soon).toBe(true);
    expect(planned[0].fireAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it('skips cancelled, completed, past and far-away sessions', () => {
    expect(planSessionReminders([row({ status: 'cancelled' })], now)).toHaveLength(0);
    expect(planSessionReminders([row({ status: 'completed' })], now)).toHaveLength(0);
    expect(planSessionReminders([row({ session_time: '09:00:00' })], now)).toHaveLength(0);
    expect(
      planSessionReminders([row({ session_date: '2027-01-20' })], now),
    ).toHaveLength(0);
    expect(planSessionReminders([row({ session_time: 'garbage' })], now)).toHaveLength(0);
  });

  it('accepts pending sessions and dedupes by booking', () => {
    const planned = planSessionReminders(
      [row({ status: 'pending' }), row({ status: 'pending' })],
      now,
    );
    expect(planned).toHaveLength(1);
  });

  it('is synced from the home notification wiring', () => {
    const home = read('lib/useHomeNotifications.ts');
    expect(home).toContain('syncSessionReminders');
  });
});

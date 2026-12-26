import * as fs from 'fs';
import * as path from 'path';
import {
  PRESENCE_ONLINE_WINDOW_MS,
  isPresenceOnline,
  msUntilPresenceOffline,
  presenceLabel,
} from '@/lib/chatDates';
import {
  reconnectDelayMs,
  shouldRetry,
  subscribeWithResubscribe,
} from '@/lib/realtimeChannel';
import { applyActiveSosFilter } from '@/lib/sosCount';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('batch2 presence: ek hi window dono taraf (26 Dec 2026)', () => {
  const now = new Date(2026, 11, 26, 12, 0, 0).getTime();
  const at = (ageMs: number) => new Date(now - ageMs).toISOString();

  it('150s window: andar Online, bahar Last seen', () => {
    expect(PRESENCE_ONLINE_WINDOW_MS).toBe(150_000);
    expect(presenceLabel(at(60_000), now)).toBe('Online');
    expect(presenceLabel(at(150_000), now)).toBe('Online');
    expect(presenceLabel(at(150_001), now)).toMatch(/^Last seen/);
    // Expert wala purana 5 minute rule ab nahi: 4 minute purana
    // message Online nahi hai.
    expect(presenceLabel(at(4 * 60_000), now)).toMatch(/^Last seen/);
    expect(isPresenceOnline(at(149_000), now)).toBe(true);
    expect(isPresenceOnline(at(151_000), now)).toBe(false);
  });

  it('timer ke liye bacha hua time exact milta hai', () => {
    expect(msUntilPresenceOffline(at(60_000), now)).toBe(90_000);
    expect(msUntilPresenceOffline(at(200_000), now)).toBeNull();
    expect(msUntilPresenceOffline(null, now)).toBeNull();
    expect(msUntilPresenceOffline('not-a-date', now)).toBeNull();
  });

  it('future timestamp (server clock aage) Online hi hai', () => {
    expect(presenceLabel(at(-5_000), now)).toBe('Online');
    expect(msUntilPresenceOffline(at(-5_000), now)).toBe(PRESENCE_ONLINE_WINDOW_MS);
  });

  it('Student aur Expert chat dono shared hook use karti hain', () => {
    const student = read('src/features/student/screens/ChatScreen.tsx');
    const expert = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(student).toContain('usePresenceLabel(participantLastMessageAt)');
    expect(expert).toContain('usePresenceLabel(lastStudentMessageAt)');
    // Purane alag-alag rule wapas na aayein.
    expect(student).not.toContain('90 * 1000');
    expect(expert).not.toContain('5 minute ke andar');
    expect(read('lib/chatDates.ts')).not.toContain('5 * 60 * 1000');
    const hook = read('lib/usePresenceLabel.ts');
    expect(hook).toContain('msUntilPresenceOffline');
    expect(hook).toContain('setTimeout');
  });
});

describe('batch2 realtime resubscribe (26 Dec 2026)', () => {
  it('CLOSED/CHANNEL_ERROR/TIMED_OUT teeno retry hain', () => {
    expect(shouldRetry('CLOSED')).toBe(true);
    expect(shouldRetry('CHANNEL_ERROR')).toBe(true);
    expect(shouldRetry('TIMED_OUT')).toBe(true);
    expect(shouldRetry('SUBSCRIBED')).toBe(false);
  });

  it('backoff 1s se 30s cap tak', () => {
    expect(reconnectDelayMs(0)).toBe(1000);
    expect(reconnectDelayMs(1)).toBe(2000);
    expect(reconnectDelayMs(2)).toBe(4000);
    expect(reconnectDelayMs(10)).toBe(30_000);
  });

  it('failure par purana hata kar ek hi naya channel, duplicate nahi', () => {
    jest.useFakeTimers();
    try {
      const channels: { cb: ((status: string) => void) | null }[] = [];
      const removed: number[] = [];
      const statuses: string[] = [];
      const stop = subscribeWithResubscribe(
        () => {
          const channel = {
            cb: null as ((status: string) => void) | null,
            subscribe(cb: (status: string) => void) {
              this.cb = cb;
              return this;
            },
          };
          channels.push(channel);
          return channel;
        },
        (channel) => { removed.push(channels.indexOf(channel)); },
        (status) => { statuses.push(status); },
      );
      expect(channels).toHaveLength(1);
      channels[0].cb?.('SUBSCRIBED');
      // Do failure status ek saath: ek hi retry banna chahiye.
      channels[0].cb?.('CHANNEL_ERROR');
      channels[0].cb?.('CLOSED');
      jest.advanceTimersByTime(999);
      expect(channels).toHaveLength(1);
      jest.advanceTimersByTime(1);
      expect(channels).toHaveLength(2);
      expect(removed).toEqual([0]);
      // Purane channel ka late status naya retry nahi banata.
      channels[0].cb?.('CLOSED');
      jest.advanceTimersByTime(60_000);
      expect(channels).toHaveLength(2);
      // Naya channel bhi fail ho to backoff badha hua (SUBSCRIBED
      // ke baad pehla retry 1s tha, ab 2s).
      channels[1].cb?.('TIMED_OUT');
      jest.advanceTimersByTime(1999);
      expect(channels).toHaveLength(2);
      jest.advanceTimersByTime(1);
      expect(channels).toHaveLength(3);
      expect(removed).toEqual([0, 1]);
      // SUBSCRIBED par backoff reset: agli failure phir 1s.
      channels[2].cb?.('SUBSCRIBED');
      channels[2].cb?.('CLOSED');
      jest.advanceTimersByTime(1000);
      expect(channels).toHaveLength(4);
      expect(statuses).toContain('SUBSCRIBED');
      // Cleanup ke baad CLOSED aaye to bhi resubscribe nahi.
      stop();
      expect(removed).toEqual([0, 1, 2, 3]);
      channels[3].cb?.('CLOSED');
      jest.advanceTimersByTime(120_000);
      expect(channels).toHaveLength(4);
    } finally {
      jest.useRealTimers();
    }
  });

  it('cleanup retry timer bhi rokta hai', () => {
    jest.useFakeTimers();
    try {
      const channels: { cb: ((status: string) => void) | null }[] = [];
      const stop = subscribeWithResubscribe(
        () => {
          const channel = {
            cb: null as ((status: string) => void) | null,
            subscribe(cb: (status: string) => void) {
              this.cb = cb;
              return this;
            },
          };
          channels.push(channel);
          return channel;
        },
        () => {},
      );
      channels[0].cb?.('CHANNEL_ERROR');
      stop();
      jest.advanceTimersByTime(120_000);
      expect(channels).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('booking ke alawa har channel helper se subscribe hota hai', () => {
    const converted = [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'components/expert/ExpertCommunityTab.tsx',
      'src/features/admin/hooks/useAdminCommunity.ts',
      'src/features/admin/hooks/useAdminUsers.ts',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'src/providers/AuthProvider.tsx',
      'lib/unreadMessages.ts',
      'lib/useAdminBadges.ts',
      'lib/useCommunityBadge.ts',
      'components/admin/AdminHelpMessages.tsx',
      'src/features/admin/screens/AdminLocationScreen.tsx',
      'components/admin/AdminOverview.tsx',
    ];
    for (const rel of converted) {
      const src = read(rel);
      expect(src).toContain('subscribeWithResubscribe');
      expect(src).not.toContain('.subscribe(');
    }
    // Poll backup jahan tha wahan ab bhi hai.
    expect(read('src/features/student/screens/ChatScreen.tsx')).toContain('60000');
    expect(read('src/features/expert/screens/ExpertChatScreen.tsx')).toContain('60_000');
    expect(read('lib/useAdminBadges.ts')).toContain('60_000');
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx')).toContain('45_000');
  });
});

describe('batch2 SOS count ek hi definition (26 Dec 2026)', () => {
  it('filter active + emergency hi lagata hai', () => {
    const calls: [string, unknown][] = [];
    const query = {
      eq(column: string, value: unknown) {
        calls.push([column, value]);
        return this;
      },
    };
    expect(applyActiveSosFilter(query)).toBe(query);
    expect(calls).toEqual([
      ['status', 'active'],
      ['is_emergency', true],
    ]);
  });

  it('badge, Overview aur Location emergency list teeno wahi filter', () => {
    const badges = read('lib/useAdminBadges.ts');
    expect(badges).toContain(
      "headCount('student_locations', (q) => applyActiveSosFilter(q))");
    // Badge par saari active location ginne wala purana rule nahi.
    expect(badges).not.toContain("q.eq('status', 'active')");
    const overview = read('components/admin/AdminOverview.tsx');
    expect(overview).toContain('applyActiveSosFilter(q)');
    const location = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(location).toContain('applyActiveSosFilter(supabase');
    // Aam location list pehle jaisi hi hai.
    expect(location).toContain(".eq('is_emergency', false)");
  });
});

// App icon badge sirf announcement / message / community post
// par (Varun, 29 Dec 2026). Band app mein number server push
// (FCM notification_count + channel showBadge) se aata hai,
// khuli app mein kul ginti message + community + announcement.
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  channelShowsBadge,
  isBadgeNotificationType,
  NOTIFICATION_CHANNELS,
} from '@/lib/badgeTypes';
import {
  badgeCountForPush,
  buildFcmMessage,
  isBadgePushType,
} from '@/supabase/functions/send-push/fcm';

jest.mock('@/lib/notificationService', () => ({
  syncAppBadgeCount: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: { channel: jest.fn(), removeChannel: jest.fn(), from: jest.fn() },
}));

import { syncAppBadgeCount } from '@/lib/notificationService';
import {
  appBadgeTotal,
  clearAppBadge,
  getAppBadgeTotal,
  setAppBadgePart,
} from '@/lib/appBadge';
import { countUnseenAnnouncements } from '@/lib/announcementBadge';

const read = (path: string) =>
  readFileSync(join(__dirname, '..', path), 'utf8');

const NON_BADGE_TYPES = [
  'mood_reminder',
  'motivational_quote',
  'booking',
  'help_request',
  'sos',
  'report',
  'report_update',
  'new_user',
  'general',
  undefined,
  null,
  42,
];

describe('badge sirf teen type par', () => {
  it('message/announcement/community_post badge wale hain', () => {
    expect(isBadgeNotificationType('message')).toBe(true);
    expect(isBadgeNotificationType('announcement')).toBe(true);
    expect(isBadgeNotificationType('community_post')).toBe(true);
    expect(isBadgePushType('message')).toBe(true);
    expect(isBadgePushType('announcement')).toBe(true);
    expect(isBadgePushType('community_post')).toBe(true);
  });

  it('baaki har type par badge nahi', () => {
    for (const type of NON_BADGE_TYPES) {
      expect(isBadgeNotificationType(type)).toBe(false);
      expect(isBadgePushType(type)).toBe(false);
      expect(badgeCountForPush(type, 5)).toBe(0);
    }
  });

  it('badge wale type par kam se kam 1, di gayi ginti waisi ki waisi', () => {
    expect(badgeCountForPush('announcement', undefined)).toBe(1);
    expect(badgeCountForPush('community_post', 0)).toBe(1);
    expect(badgeCountForPush('message', 3)).toBe(3);
    expect(badgeCountForPush('message', 2.9)).toBe(2);
  });
});

describe('Android channels ka showBadge niyam', () => {
  it('sirf messages/announcements/community showBadge true', () => {
    const badgeChannels = NOTIFICATION_CHANNELS
      .filter((channel) => channel.showBadge)
      .map((channel) => channel.id);
    expect(badgeChannels).toEqual(['messages', 'announcements', 'community']);
  });

  it('baaki channel bina-badge _v2 id par hain', () => {
    for (const id of [
      'general_v2', 'bookings_v2', 'reminders_v2',
      'admin_v2', 'sos_v2', 'motivational_v2',
    ]) {
      expect(channelShowsBadge(id)).toBe(false);
    }
    expect(channelShowsBadge('messages')).toBe(true);
    expect(channelShowsBadge('announcements')).toBe(true);
    expect(channelShowsBadge('community')).toBe(true);
    expect(channelShowsBadge('koi-anjaan-channel')).toBe(false);
  });
});

describe('band app: FCM payload ka notification_count', () => {
  const note = (type: string, channelId: string, badgeCount?: number) =>
    buildFcmMessage('tok', {
      title: 'Calm Space',
      body: 'Open Calm Space',
      channelId,
      data: { type },
      badgeCount,
    }).message;

  it('message par unread ginti notification_count mein jaati hai', () => {
    const msg = note('message', 'messages', 3);
    expect(msg.android.notification.notification_count).toBe(3);
    expect(msg.apns?.payload.aps.badge).toBe(3);
  });

  it('announcement/community par notification_count 1', () => {
    expect(note('announcement', 'announcements', 1)
      .android.notification.notification_count).toBe(1);
    expect(note('community_post', 'community', 1)
      .android.notification.notification_count).toBe(1);
  });

  it('baaki type par notification_count/badge payload mein hai hi nahi', () => {
    for (const [type, channelId] of [
      ['booking', 'bookings_v2'],
      ['help_request', 'admin_v2'],
      ['sos', 'sos_v2'],
      ['report', 'admin_v2'],
      ['report_update', 'general_v2'],
      ['new_user', 'admin_v2'],
    ] as const) {
      // Galti se badgeCount aa bhi jaaye to payload mein nahi jayega.
      const msg = note(type, channelId, 7);
      expect(msg.android.notification).not.toHaveProperty('notification_count');
      expect(msg).not.toHaveProperty('apns');
      expect(msg.android.notification.channel_id).toBe(channelId);
    }
  });

  it('server channel id aur badgeCount sahi jagah bhejta hai', () => {
    const server = read('supabase/functions/send-push/index.ts');
    expect(server).toContain("channelId = 'announcements'");
    expect(server).toContain("channelId = 'community'");
    expect(server).toContain("channelId: 'messages'");
    expect(server).toContain("channelId = 'bookings_v2'");
    expect(server).toContain("channelId = 'admin_v2'");
    expect(server).toContain("channelId = 'sos_v2'");
    expect(server).toContain("channelId = 'general_v2'");
    expect(server).toContain('badgeCount: badgeCountForPush(event.type, 1)');
    expect(server).toContain("badgeCount: badgeCountForPush('message', unreadCount ?? 1)");
    // Purane badge wale channel id server se nahi jaane chahiye.
    expect(server).not.toContain("channelId = 'bookings'");
    expect(server).not.toContain("channelId = 'admin'");
    expect(server).not.toContain("channelId = 'sos'");
    expect(server).not.toContain("channelId = 'default'");
  });
});

describe('khuli app: kul badge ginti', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearAppBadge();
    jest.clearAllMocks();
  });

  it('kul = message + community + announcement', () => {
    expect(appBadgeTotal({ messages: 2, community: 3, announcements: 1 }))
      .toBe(6);
    expect(appBadgeTotal({ messages: 0, community: 0, announcements: 0 }))
      .toBe(0);
    expect(appBadgeTotal({ messages: -1, community: Number.NaN, announcements: 2 }))
      .toBe(2);
  });

  it('hissa badle to kul number phone par sync hota hai, ghate bhi', () => {
    setAppBadgePart('messages', 2, 'user-one');
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(2);
    setAppBadgePart('community', 3, 'user-one');
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(5);
    setAppBadgePart('announcements', 1, 'user-one');
    expect(getAppBadgeTotal()).toBe(6);
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(6);
    // Message padh liye / community khul gayi / announcement
    // dikh gayi: number ghat-ta hai, aakhir mein saaf.
    setAppBadgePart('messages', 0, 'user-one');
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(4);
    setAppBadgePart('community', 0, 'user-one');
    setAppBadgePart('announcements', 0, 'user-one');
    expect(getAppBadgeTotal()).toBe(0);
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(0);
  });

  it('account badle to purane user ka number nahi rehta', () => {
    setAppBadgePart('messages', 4, 'user-one');
    setAppBadgePart('community', 2, 'user-one');
    expect(getAppBadgeTotal()).toBe(6);
    setAppBadgePart('messages', 1, 'user-two');
    expect(getAppBadgeTotal()).toBe(1);
    expect(syncAppBadgeCount).toHaveBeenLastCalledWith(1);
  });
});

describe('announcement unseen ginti', () => {
  const lastSeen = '2026-12-29T00:00:00.000Z';
  const row = (over: Record<string, unknown>) => ({
    sender_id: 'expert-1',
    receiver_type: 'ALL',
    title: 'Notice',
    message: 'Kal chhutti hai',
    created_at: '2026-12-29T01:00:00.000Z',
    ...over,
  });

  it('last-seen ke baad ki, mere audience ki announcement ginni hai', () => {
    const rows = [
      row({}),
      row({ receiver_type: 'STUDENTS' }),
      // Purani: last-seen se pehle ki, nahi ginni.
      row({ created_at: '2026-12-28T01:00:00.000Z' }),
      // Apni bheji hui, nahi ginni.
      row({ sender_id: 'me' }),
      // Dusre audience ki, nahi ginni.
      row({ receiver_type: 'EXPERTS' }),
      // Session-complete message announcement nahi hai.
      row({ title: 'Session completed', message: 'Your session is complete' }),
    ];
    expect(countUnseenAnnouncements(rows, lastSeen, 'me', 'STUDENT')).toBe(2);
    expect(countUnseenAnnouncements(rows, lastSeen, 'me', 'EXPERT')).toBe(2);
  });

  it('galat last-seen par ginti 0', () => {
    expect(countUnseenAnnouncements([row({})], 'galat', 'me', 'STUDENT'))
      .toBe(0);
  });
});

describe('local notification aur handler ka badge niyam', () => {
  const service = read('lib/notificationService.ts');

  it('handler shouldSetBadge sirf badge wale type par', () => {
    expect(service).toContain(
      'shouldSetBadge: isBadgeNotificationType(data?.type)',
    );
    expect(service).not.toContain('shouldSetBadge: true');
  });

  it('mood/motivational/sendLocalNotification badge 0, bina-badge channel', () => {
    expect(service).toContain("channelId: 'reminders_v2'");
    expect(service).toContain("channelId: 'motivational_v2'");
    expect(service).toContain("channelId: 'general_v2'");
    // Teen jagah badge: 0 (sendLocal, mood, motivational).
    expect(service.match(/badge: 0/g)?.length).toBeGreaterThanOrEqual(3);
    expect(service).not.toContain("channelId: 'reminders'");
    expect(service).not.toContain("channelId: 'motivational'");
  });

  it('session reminder badge 0, bookings_v2 showBadge false', () => {
    const session = read('lib/sessionReminders.ts');
    expect(session).toContain("setNotificationChannelAsync('bookings_v2'");
    expect(session).toContain('showBadge: false');
    expect(session).toContain('badge: 0');
    expect(session).toContain("channelId: 'bookings_v2'");
  });

  it('channel setup showBadge niyam ke saath banta hai', () => {
    expect(service).toContain('showBadge: channel.showBadge');
    expect(service).toContain("setNotificationChannelAsync('messages'");
    expect(service).toContain('showBadge: true');
  });
});

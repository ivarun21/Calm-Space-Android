// Varun, 26 Dec 2026:
// 1) Authenticator/Passkey Please wait overlap: loading mein sirf
//    ek Please wait button, haalat pakki par Set up/Turn off (ya
//    Add a passkey), har haalat ki alag key.
// 2) Motivational quotes local schedule sab roles ke liye:
//    5:00 Good Morning, 9/12/15/18 quote, 21:30 Good Night,
//    4 din cycle repeat, har notification mein sahi emoji
//    (GM ugta suraj, GN alag taare, quotes mein
//    smiley/hansne/aag/laal-gulaabi dil). Logout par cancel,
//    duplicate nahi, mood ke 6 reminder nahi tootte.
import * as fs from 'fs';
import * as path from 'path';
import {
  MOTIVATIONAL_QUOTE_DAYS, motivationalCycleDay, planMotivationalQuotes,
} from '@/lib/motivationalQuotes';
import { REMINDER_HOURS } from '@/lib/accountSettings';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

const EXACT_QUOTES = [
  [
    'Aaj ka din tumhara hai, ek chhota kadam se shuru karo.',
    'Chhota kadam bhi kadam hota hai.',
    'Rukna mat, dheere chalna bhi aage badhna hai.',
    'Tum kar sakte ho, bas ek baar aur koshish karo.',
    'Aaj ki mehnat kal ki taakat hai.',
    'Aaj ke liye itna kaafi hai, aaram karo.',
  ],
  [
    'Nayi subah, nayi ummeed.',
    'Mushkil hai, namumkin nahi.',
    'Apne aap par bharosa rakho.',
    'Galti se seekho, galti se daro mat.',
    'Jo aaj seekha, wo kal kaam aayega.',
    'Kal phir nayi shuruaat hogi.',
  ],
  [
    'Muskurao, din achha jayega.',
    'Ek samay par ek kaam karo.',
    'Thak gaye ho to aaram karo, haar mat mano.',
    'Tum akele nahi ho, madad maangna kamzori nahi hai.',
    'Chhoti jeet bhi jeet hoti hai.',
    'Man ko shaant rakho, neend achhi aayegi.',
  ],
  [
    'Aaj kuch achha zaroor hoga.',
    'Dhyaan se chalo, manzil paas hai.',
    'Apni raftaar se chalo, dusron se tulna mat karo.',
    'Har din ek naya mauka hai.',
    'Tumne aaj bhi koshish ki, yahi badi baat hai.',
    'Kal milte hain nayi taakat ke saath.',
  ],
];

describe('motivational quotes: exact shabd, samay, emoji', () => {
  it('4 din, har din 6 slot, quotes exact', () => {
    expect(MOTIVATIONAL_QUOTE_DAYS).toHaveLength(4);
    MOTIVATIONAL_QUOTE_DAYS.forEach((day, index) => {
      expect(day).toHaveLength(6);
      expect(day.map((entry) => entry.quote)).toEqual(EXACT_QUOTES[index]);
      expect(day.map((entry) => [entry.hour, entry.minute])).toEqual([
        [5, 0], [9, 0], [12, 0], [15, 0], [18, 0], [21, 30],
      ]);
    });
  });

  it('Good Morning mein ugta suraj, Good Night mein alag taare', () => {
    const stars = new Set<string>();
    for (const day of MOTIVATIONAL_QUOTE_DAYS) {
      expect(day[0].title).toContain('Good Morning');
      expect(day[0].title).toContain('🌅');
      expect(day[0].emoji).toContain('🌅');
      expect(day[5].title).toContain('Good Night');
      const star = ['⭐', '🌟', '✨', '💫', '🌠']
        .find((emoji) => day[5].title.includes(emoji) || day[5].emoji.includes(emoji));
      expect(star).toBeTruthy();
      stars.add(day[5].title);
    }
    // Chaaron raat ke taare ek jaise nahi hain.
    expect(stars.size).toBe(4);
  });

  it('har quote mein emoji, dil/smiley/hansne/aag sab aate hain', () => {
    const all = MOTIVATIONAL_QUOTE_DAYS.flat();
    for (const entry of all) {
      expect(entry.emoji.length).toBeGreaterThan(0);
      expect(entry.title).toMatch(/[^\x00-\x7F]/u);
    }
    const emojis = all.map((entry) => entry.emoji).join('');
    for (const emoji of ['❤️', '🩷', '💖', '😊', '😄', '🔥', '🌅']) {
      expect(emojis).toContain(emoji);
    }
  });
});

describe('motivational quotes: 4 din cycle planner', () => {
  it('cycle Din 4 ke baad Din 1 par wapas aata hai', () => {
    const start = new Date(2026, 11, 26, 0, 0);
    const days = [0, 1, 2, 3, 4, 5].map((offset) =>
      motivationalCycleDay(new Date(2026, 11, 26 + offset)));
    expect(days[4]).toBe(days[0]);
    expect(days[5]).toBe(days[1]);
    expect(new Set(days.slice(0, 4))).toEqual(new Set([1, 2, 3, 4]));
    const planned = planMotivationalQuotes(start, 5);
    const mornings = planned.filter((entry) => entry.kind === 'good_morning');
    expect(mornings).toHaveLength(5);
    expect(mornings[4].quote).toBe(mornings[0].quote);
    expect(mornings[4].cycleDay).toBe(mornings[0].cycleDay);
  });

  it('beete hue slot nahi lagte aur slotKey duplicate nahi hota', () => {
    const planned = planMotivationalQuotes(new Date(2026, 11, 26, 10, 0), 14);
    expect(planned.every((entry) => entry.fireAt.getTime() > new Date(2026, 11, 26, 10, 0).getTime())).toBe(true);
    expect(planned.some((entry) => entry.slotKey === '2026-12-26-05:00')).toBe(false);
    expect(planned.some((entry) => entry.slotKey === '2026-12-26-09:00')).toBe(false);
    expect(new Set(planned.map((entry) => entry.slotKey)).size).toBe(planned.length);
    for (const entry of planned) {
      expect(entry.body).toContain(entry.quote);
      expect(entry.body).toContain(entry.emoji);
    }
  });

  it('mood ke 6 reminder slot waise ke waise hain', () => {
    expect([...REMINDER_HOURS]).toEqual([8, 11, 14, 16, 18, 20]);
  });
});

describe('motivational quotes: schedule wiring', () => {
  const service = read('lib/notificationService.ts');

  it('local DATE schedule, alag type/channel/key, duplicate saaf', () => {
    expect(service).toContain('ensureMotivationalQuoteSchedule');
    expect(service).toContain("type: 'motivational_quote'");
    expect(service).toContain("channelId: 'motivational'");
    expect(service).toContain('SchedulableTriggerInputTypes.DATE');
    expect(service).toContain('keptSlotKeys');
    expect(service).toContain('motivationalQuoteNotificationIdKey');
    // Mood wala schedule apni jagah hai, quote wala use nahi chhoota.
    expect(service).toContain("type: 'mood_reminder'");
    expect(service).toContain('ensureDailyMoodReminder');
  });

  it('sab roles: AuthProvider session par aur har home par schedule', () => {
    expect(read('src/providers/AuthProvider.tsx'))
      .toContain('ensureMotivationalQuoteSchedule(session.user.id)');
    const home = read('lib/useHomeNotifications.ts');
    expect(home).toContain('ensureMotivationalQuoteSchedule(userId)');
    expect(home).toContain('ensureMotivationalQuoteSchedule(callbacksRef.current.userId)');
    // Student/Expert/Admin teeno home yahi hook use karte hain;
    // Peer student home se aata hai.
    for (const screen of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      expect(read(screen)).toContain('useHomeNotifications');
    }
  });

  it('logout pakka hone ke baad hi quote schedule cancel hota hai', () => {
    const logout = read('lib/sessionLogout.ts');
    expect(logout).toContain('cancelMotivationalQuoteSchedule(userId)');
    expect(logout.indexOf('signedOut = true'))
      .toBeLessThan(logout.indexOf('cancelMotivationalQuoteSchedule(userId)'));
    // Baaki local schedule bhi logout par saaf hota hai.
    expect(service).toContain('cancelAllScheduledNotificationsAsync');
  });
});

describe('Please wait overlap: Authenticator aur Passkey', () => {
  it('Authenticator loading mein sirf ek Please wait, phir Set up/Turn off', () => {
    const mfa = read('components/settings/MfaSettingsSection.tsx');
    expect(mfa).toContain('loading && !verified && !enrollment');
    expect(mfa).toContain('key="mfa-loading"');
    expect(mfa).toContain('key="mfa-setup"');
    expect(mfa).toContain('key="mfa-turn-off"');
    // Loading wala button Set up/Turn off se pehle aata hai aur
    // teeno ki key alag hai, label overlap nahi karega.
    expect(mfa.indexOf('key="mfa-loading"'))
      .toBeLessThan(mfa.indexOf('key="mfa-turn-off"'));
    expect(mfa.indexOf('key="mfa-loading"'))
      .toBeLessThan(mfa.indexOf('key="mfa-setup"'));
    expect(mfa).toContain('Set up authenticator app');
    expect(mfa).toContain('Turn off authenticator');
  });

  it('Passkey loading mein sirf ek Please wait, phir Add a passkey', () => {
    const passkey = read('components/settings/PasskeySettingsSection.tsx');
    expect(passkey).toContain('key="passkey-loading"');
    expect(passkey).toContain('key="passkey-add"');
    expect(passkey.indexOf('key="passkey-loading"'))
      .toBeLessThan(passkey.indexOf('key="passkey-add"'));
    expect(passkey).toContain('Add a passkey');
    // Add aur Remove ka Please wait ek saath nahi dikhta.
    expect(passkey).toContain("busy === 'add' ? 'Please wait...'");
    expect(passkey).toContain("busy === 'remove' && removingId === item.id");
  });
});

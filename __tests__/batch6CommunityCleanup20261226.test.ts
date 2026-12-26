import { readFileSync } from 'fs';
import { join } from 'path';
import {
  mapCommunityCommentRow,
  mapCommunityFeedRow,
  mapLegacyCommunityComment,
  mapLegacyCommunityPost,
} from '@/lib/communityFeed';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// Batch 6 (26 Dec 2026): Community shared mapping, purana dead code
// saaf, Passkey comment theek, Play Integrity log signal, booking
// ke paanch channel resubscribe helper par.
describe('batch6 community shared mapping', () => {
  const feedRow = {
    id: 'p1', author_id: 'u1', author_name: 'Asha',
    author_username: 'asha', author_profile_pic: 2,
    author_type: 'STUDENT', content: 'hi', media_url: null,
    media_type: null, created_at: '2026-12-26T00:00:00Z',
  };

  it('anonymous par naam khaali, expert/admin par author dikhta hai', () => {
    expect(mapCommunityFeedRow(feedRow, true).author_name).toBe('');
    expect(mapCommunityFeedRow(feedRow, true).author_username).toBe('');
    expect(mapCommunityFeedRow(feedRow, false).author_name).toBe('Asha');
    const legacy = {
      id: 'p2', profile_id: 'u2', user_id: '241300001',
      content: 'x', media_url: null, media_type: null,
      created_at: '2026-12-26T00:00:00Z',
      profiles: { name: 'Ravi', username: 'ravi', profile_picture_index: 1, type: 'EXPERT' },
    };
    expect(mapLegacyCommunityPost(legacy, true).author_name).toBe('');
    expect(mapLegacyCommunityPost(legacy, false).author_name).toBe('Ravi');
    expect(mapLegacyCommunityPost(legacy, false).author_id).toBe('u2');
  });

  it('comments: anonymous naam khaali, isExpert sahi', () => {
    const row = {
      id: 'c1', post_id: 'p1', author_id: 'u3', author_name: 'Meera',
      author_username: 'meera', author_profile_pic: 0,
      author_type: 'EXPERT', content: 'ok',
      created_at: '2026-12-26T00:00:00Z',
    };
    expect(mapCommunityCommentRow(row, true).author_name).toBe('');
    expect(mapCommunityCommentRow(row, true).isExpert).toBe(true);
    expect(mapCommunityCommentRow(row, false).author_name).toBe('Meera');
    const legacy = {
      id: 'c2', post_id: 'p1', profile_id: 'u4', content: 'ok',
      created_at: '2026-12-26T00:00:00Z',
      profiles: { name: 'Dev', username: 'dev', profile_picture_index: 3, type: 'STUDENT' },
    };
    expect(mapLegacyCommunityComment(legacy, true).author_username).toBe('');
    expect(mapLegacyCommunityComment(legacy, false).author_name).toBe('Dev');
    expect(mapLegacyCommunityComment(legacy, false).isExpert).toBe(false);
  });

  it('teeno panel shared mapping use karte hain, select apna rehta hai', () => {
    const student = read('src/features/student/screens/BuddyConnectScreen.tsx');
    const expert = read('src/features/community/hooks/useCommunity.ts');
    const admin = read('src/features/admin/hooks/useAdminCommunity.ts');
    for (const src of [student, expert, admin]) {
      expect(src).toContain("from '@/lib/communityFeed'");
      expect(src).toContain('mapLegacyCommunityPost');
      expect(src).toContain('mapLegacyCommunityComment');
    }
    // Student select mein author naam aata hi nahi.
    expect(student).not.toContain('author_name, author_username');
    expect(student).toContain('mapCommunityFeedRow(row, true)');
    expect(expert).toContain('mapCommunityFeedRow(row, false)');
    expect(admin).toContain('mapCommunityFeedRow(row, false)');
  });
});

describe('batch6 dead code cleanup', () => {
  it('email-link reset gaya, email OTP aur in-app OTP bache', () => {
    const lib = read('lib/forgotPassword.ts');
    expect(lib).not.toContain('requestPasswordReset');
    expect(lib).not.toContain('FORGOT_PASSWORD_GENERIC_MESSAGE');
    expect(lib).toContain('sendResetOtpDetailed');
    expect(lib).toContain('verifyResetOtp');
    expect(lib).toContain('requestInAppResetOtp');
  });

  it('broadcast push gaya, rationale modal aur baaki push bache', () => {
    const lib = read('lib/notificationService.ts');
    expect(lib).not.toContain('sendNotificationToUserType');
    expect(lib).toContain('sendPushNotificationToUsers');
    expect(lib).toContain('requestEventPush');
    expect(lib).toContain('sendLocalNotification');
    expect(lib).toContain('syncAppBadgeCount');
    for (const home of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      expect(read(home)).toContain('<PermissionRationaleModal');
    }
  });

  it('passkey delete nahi, section hidden, comment sahi', () => {
    const section = read('components/settings/PasskeySettingsSection.tsx');
    expect(section).toContain('Add a passkey');
    expect(section).toContain('stays hidden');
    expect(read('lib/passkey.ts')).toContain('delete nahi karna');
  });

  it('play integrity sirf log signal, fail-open, koi block nahi', () => {
    const lib = read('lib/playIntegrity.ts');
    expect(lib).toContain("logger.warn('Play Integrity verdict', signal)");
    expect(lib).toContain('if (!playIntegrityCloudProjectNumber()) return null;');
    expect(lib).not.toContain('signOut');
  });
});

describe('batch6 booking channels helper par', () => {
  it('paancho channel subscribeWithResubscribe se, direct subscribe nahi', () => {
    for (const file of [
      'src/features/expert/screens/ExpertClientsScreen.tsx',
      'src/features/expert/screens/ExpertScheduleScreen.tsx',
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/student/screens/PeerScheduleScreen.tsx',
      'src/features/student/hooks/useSessionHistory.ts',
    ]) {
      const src = read(file);
      expect(src).toContain('subscribeWithResubscribe');
      expect(src).toContain('stopRealtime()');
      expect(src).not.toContain('.subscribe(');
    }
  });
});

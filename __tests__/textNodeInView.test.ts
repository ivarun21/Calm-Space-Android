import * as fs from 'fs';
import * as path from 'path';

// Regression: `{item.content && <Text/>}` renders the empty string as a
// text node inside a View when a media-only post has content ''.
// React Native Web logs "Unexpected text node: . ..." and native can
// crash. String/number conditions must be coerced with !!.
const FILES: Record<string, string[]> = {
  'src/features/student/screens/BuddyConnectScreen.tsx': [
    '{!!item.content && (',
    '{!!item.media_url && (',
    '{!!selectedPostForComments.content && (',
  ],
  'components/admin/CommunityPostCard.tsx': [
    '{!!post.content && (',
    '{!!post.media_url && (',
  ],
  'components/admin/AdminUserCard.tsx': ['{!!user.request_status && ('],
  'src/features/admin/screens/AdminLocationScreen.tsx': [
    '{!!location.address && (',
  ],
  'src/features/expert/screens/ExpertClientsScreen.tsx': [
    '{!!session.student_email && (',
    '{!!session.booking_mode && (',
    '{!!session.notes && (',
  ],
  'src/features/student/screens/PeerClientsScreen.tsx': [
    '{!!profile?.registration_number && (',
    '{!!client.booking_mode && (',
    '{!!client.notes && (',
    '{!!selectedClient.studentType && (',
    '{!!selectedClient.booking_mode && (',
    '{!!selectedClient.notes && (',
  ],
  'components/student/modals/BookingModal.tsx': [
    '{!!selectedTime && (<>',
    "&& !!selectedTime && (<>",
  ],
};

describe('no bare string/number && JSX (text node in View)', () => {
  for (const [rel, needles] of Object.entries(FILES)) {
    it(rel, () => {
      const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      for (const needle of needles) {
        expect(src).toContain(needle);
      }
    });
  }

  it('web badge is skipped (badgin title error)', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'lib/notificationService.ts'),
      'utf8',
    );
    expect(src).toContain("if (Platform.OS === 'web') return;");
  });
});

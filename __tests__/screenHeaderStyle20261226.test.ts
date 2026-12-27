import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: sabhi header Admin Settings wale style mein —
// lavender-to-pink gradient band, neeche gol corner, icon + bada
// title centre mein, sabhi panel ki screens par. Expert Settings /
// Personal Settings ke corner par refresh button nahi: app live hai,
// data apne aap update hota hai.
describe('sabhi header ek hi style (26 Dec 2026)', () => {
  it('shared ScreenHeader screenshot wala style rakhta hai', () => {
    const h = read('components/ScreenHeader.tsx');
    expect(h).toContain("colors={['#E7E4FB', '#FBDCE6']}");
    expect(h).toContain('borderBottomLeftRadius: 26');
    expect(h).toContain('borderBottomRightRadius: 26');
    expect(h).toContain('fontSize: 26');
    expect(h).toContain("fontWeight: '800'");
    expect(h).toContain('paddingBottom: compact ? 10 : 14');
    expect(h).toContain("color: '#171233'");
    expect(h).toContain('size={compact ? 22 : 26}');
    expect(h).toContain('sideWidth = 48');
  });

  it('har panel ki screens shared header use karti hain', () => {
    const files = [
      // Student / Peer
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/student/screens/StudentChangePasswordScreen.tsx',
      'src/features/student/screens/StudentCalmScreen.tsx',
      'src/features/student/screens/StudentEmergencyScreen.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/student/screens/JournalScreen.tsx',
      'src/features/student/screens/DoodleScreen.tsx',
      'src/features/student/screens/PeerScreen.tsx',
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/student/screens/PeerScheduleScreen.tsx',
      // Expert
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/expert/screens/ExpertPersonalSettingsScreen.tsx',
      'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
      'src/features/expert/screens/ExpertEmergencyScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
      'src/features/expert/screens/ExpertClientsScreen.tsx',
      'src/features/expert/screens/ExpertScheduleScreen.tsx',
      'components/expert/ExpertCommunityTab.tsx',
      'components/expert/ExpertMoodTab.tsx',
      // Admin
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
      'src/features/admin/screens/AdminPersonalSettingsScreen.tsx',
      'src/features/admin/screens/AdminAppSettingsScreen.tsx',
      'src/features/admin/screens/AdminDataCleanupScreen.tsx',
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
      'src/features/admin/screens/AdminLocationScreen.tsx',
      // Shared / legal / toolkit
      'src/features/shared/screens/SupportScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'src/features/shared/screens/MoodPlaylistsScreen.tsx',
      'src/features/shared/screens/NewChatScreen.tsx',
      'src/features/legal/screens/PrivacyScreen.tsx',
      'src/features/legal/screens/TermsScreen.tsx',
      'src/features/toolkit/screens/toolkit-breathing.tsx',
      'src/features/toolkit/screens/three-minute-gratitude.tsx',
      'src/features/toolkit/screens/toolkit-focus.tsx',
      'src/features/toolkit/screens/toolkit-grounding.tsx',
      'src/features/toolkit/screens/toolkit-movement.tsx',
      'src/features/toolkit/screens/mandala-editor.tsx',
    ];
    for (const file of files) {
      expect(read(file)).toContain('<ScreenHeader');
    }
  });

  it('Expert Settings aur Personal Settings par refresh button nahi', () => {
    const settings = read('src/features/expert/screens/ExpertSettingsScreen.tsx');
    const personal = read('src/features/expert/screens/ExpertPersonalSettingsScreen.tsx');
    expect(settings).not.toContain('Refresh profile');
    expect(settings).not.toContain('name="refresh"');
    expect(personal).not.toContain('name="refresh"');
  });
});

import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: jo title centre mein hai woh asal centre par ho.
// Back circle ki width fixed 48 hai, doosri taraf utni hi jagah rakho,
// warna title Back ki taraf se khisak jata hai. Jo heading left mein
// sahi hai (My Conversations, My Schedule) woh left hi rahegi.
describe('centred header titles asal centre par', () => {
  it('Back pill ki width fixed hai', () => {
    expect(read('components/BackButton.tsx')).toContain('width: 48');
  });

  it('Back wale centred title ke saamne 48 ki jagah hai', () => {
    const files = [
      'src/features/toolkit/screens/toolkit-breathing.tsx',
      'src/features/toolkit/screens/three-minute-gratitude.tsx',
      'src/features/shared/screens/SupportScreen.tsx',
      'src/features/student/screens/StudentCalmScreen.tsx',
      'src/features/shared/screens/MoodPlaylistsScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
    ];
    for (const file of files) {
      expect(read(file)).toContain('<View style={{ width: 48 }} />');
    }
  });

  it('spacer style 48 hai, purana 88/44/40/80 nahi', () => {
    expect(read('src/features/shared/screens/NewChatScreen.tsx')).toContain('width: 48');
    expect(read('src/features/student/screens/PeerClientsScreen.tsx')).toContain('width: 48');
    expect(read('src/features/legal/screens/PrivacyScreen.tsx')).toContain('width: 48');
    expect(read('src/features/expert/screens/ExpertChangePasswordScreen.tsx')).toContain('width: 48');
  });

  it('left wali sahi heading left hi hai', () => {
    expect(read('src/features/student/screens/MessagesScreen.tsx')).toContain("textAlign: 'left'");
    expect(read('src/features/expert/screens/ConsultationScreen.tsx')).toContain("textAlign: 'left'");
  });
});

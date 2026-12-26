import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: jo title centre mein hai woh asal centre par ho.
// Back circle ki width fixed 48 hai, doosri taraf utni hi jagah rakho,
// warna title Back ki taraf se khisak jata hai. Baad mein usi din
// Varun ne sabhi header ek hi style mein centre kar diye, isliye ab
// shared ScreenHeader dono taraf barabar jagah rakhta hai.
describe('centred header titles asal centre par', () => {
  it('Back pill ki width fixed hai', () => {
    expect(read('components/BackButton.tsx')).toContain('width: 48');
  });

  it('shared header dono taraf barabar jagah rakhta hai', () => {
    const header = read('components/ScreenHeader.tsx');
    expect(header).toContain('sideWidth = 48');
    expect(header).toContain('width: sideWidth');
    const files = [
      'src/features/toolkit/screens/toolkit-breathing.tsx',
      'src/features/toolkit/screens/three-minute-gratitude.tsx',
      'src/features/shared/screens/SupportScreen.tsx',
      'src/features/student/screens/StudentCalmScreen.tsx',
      'src/features/shared/screens/MoodPlaylistsScreen.tsx',
      'src/features/shared/screens/LearningSupportScreen.tsx',
      'src/features/admin/screens/AdminChangePasswordScreen.tsx',
      'src/features/shared/screens/NewChatScreen.tsx',
      'src/features/student/screens/PeerClientsScreen.tsx',
      'src/features/legal/screens/PrivacyScreen.tsx',
      'src/features/expert/screens/ExpertChangePasswordScreen.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
    ];
    for (const file of files) {
      expect(read(file)).toContain('<ScreenHeader');
    }
  });
});

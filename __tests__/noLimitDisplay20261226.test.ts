import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: complete app mein limit mat dikhao, jaise
// "latest 50". Andar ki limit waisi hi hai, screen par number nahi.
describe('limit screen par nahi dikhta', () => {
  it('Admin bookings aur activity par latest wala number nahi', () => {
    expect(read('components/admin/AdminOverview.tsx')).not.toContain('latest 50');
    expect(read('components/admin/ActivityLogs.tsx')).not.toContain('latest 500');
  });

  it('media, pin, post aur gratitude par limit number nahi', () => {
    const files = [
      'components/community/CommunityMediaSourceButtons.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/community/hooks/useCommunity.ts',
      'lib/communityMedia.ts',
      'lib/resourceUpload.ts',
      'src/features/toolkit/screens/three-minute-gratitude.tsx',
      'src/features/student/screens/JournalScreen.tsx',
    ];
    for (const file of files) {
      const text = read(file);
      expect(text).not.toMatch(/up to \d|Pin limit|under \d+ MB/);
    }
  });
});

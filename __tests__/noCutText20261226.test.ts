import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: kahin bhi incomplete word ya sentence nahi
// dikhna chahiye. Text ya to poora wrap hoga, ya size chhota karke
// fit hoga (adjustsFontSizeToFit + minimumFontScale).
describe('kata hua text kahin nahi', () => {
  it('Messages header subtitle poora wrap hota hai', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).toContain('<Text style={styles.headerSubtitle}>Private chats');
  });

  it('quote aur journal title slice se nahi kat-te', () => {
    expect(read('lib/chatReply.ts')).not.toContain('…');
    expect(read('src/features/student/screens/JournalScreen.tsx')).not.toContain('slice(0, 42)');
  });

  it('jo Text ek line mein fit hota hai uska minimum size pakka hai', () => {
    const files = [
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'components/admin/AdminStatsRow.tsx',
    ];
    for (const file of files) {
      for (const line of read(file).split('\n')) {
        if (line.includes('adjustsFontSizeToFit')) {
          expect(line).toContain('minimumFontScale');
        }
      }
    }
  });
});

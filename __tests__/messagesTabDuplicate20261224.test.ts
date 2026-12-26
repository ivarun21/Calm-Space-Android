import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 24 Dec 2026: tab bar ka Messages button hatao, kyunki
// home par already Messages button hai. Jahan duplicate hai wahi
// hata hai; jahan tab hi ekmatra rasta hai wahan rehta hai.
describe('messages tab duplicate 2026-12-24', () => {
  it('Student home: Messages button hai, tab bar me Messages nahi', () => {
    const src = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(src).toContain('label="Messages"');
    expect(src).not.toContain("key: 'messages'");
  });

  it('Expert home: Consultations button hai, tab bar me Messages nahi', () => {
    const src = read('src/features/expert/screens/ExpertHomeScreen.tsx');
    expect(src).toContain('label="Consultations"');
    expect(src).not.toContain("key: 'messages'");
  });

  it('Admin home: alag Messages button nahi, isliye tab rehta hai', () => {
    const src = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(src).not.toContain('label="Messages"');
    expect(src).toContain("key: 'messages'");
  });

  it('Community/Settings tab bar se bhi Messages hata (24 Dec baad me)', () => {
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).not.toContain("go('/student/message')");
    expect(bar).not.toContain("go('/expert/consultation')");
    expect(bar).toContain("go('/admin/message')");
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .not.toContain("key: 'messages'");
  });
});

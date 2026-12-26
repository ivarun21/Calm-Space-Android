import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 24 Dec 2026: Community aur Settings tab par bhi tab bar
// me Messages button dikhta tha, wahan se bhi hatao. Student home
// par Messages button aur Expert home par Consultations button
// already hai (unread badge ke saath), isliye un dono panels ke
// tab bar me Messages duplicate tha. Admin home par alag Messages
// button nahi hai, wahan tab hi ekmatra rasta hai, woh rehta hai.
describe('messages tab community/settings 2026-12-24', () => {
  it('Student Community (BuddyConnect) tab bar me Messages nahi', () => {
    const src = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(src).not.toContain("key: 'messages'");
    expect(src).toContain("key: 'community'");
    expect(src).toContain("key: 'setting'");
  });

  it('PanelTabBar: Student/Expert me Messages nahi, Admin me hai', () => {
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).not.toContain("go('/student/message')");
    expect(bar).not.toContain("go('/expert/consultation')");
    expect(bar).toContain("go('/admin/message')");
    // Settings/Community tabs waisi hi rehti hain.
    expect(bar).toContain("go('/student/buddy-connect')");
    expect(bar).toContain("go('/expert/expert-setting')");
    expect(bar).toContain("go('/admin/admin-setting')");
  });

  it('Student/Expert Settings screens PanelTabBar hi use karti hain', () => {
    expect(read('src/features/student/screens/StudentSettingsScreen.tsx'))
      .toContain('<PanelTabBar panel="student" active="settings"');
    expect(read('src/features/expert/screens/ExpertSettingsScreen.tsx'))
      .toContain('<PanelTabBar panel="expert" active="settings" />');
    expect(read('src/features/admin/screens/AdminSettingsScreen.tsx'))
      .toContain('<PanelTabBar panel="admin" active="settings" />');
  });

  it('home wale Messages/Consultations button badge ke saath rehte hain', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx'))
      .toContain('label="Messages" badge={unreadMessages}');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx'))
      .toContain('label="Consultations"');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx'))
      .toContain('badge={unreadMessages}');
  });
});

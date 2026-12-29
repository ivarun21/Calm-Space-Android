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
    const src = read('components/FixedTabBar.tsx');
    expect(src).not.toContain("key: 'messages', label: 'Messages', icon: 'chatbubbles',\n        active: active === 'messages', badge: unreadMessages,\n        onPress: active === 'messages' ? () => {} : goScreen('/student/message'");
    expect(src).toContain("key: 'community'");
    expect(src).toContain("key: 'setting'");
  });

  it('FixedTabBar: Student/Expert me Messages nahi, Admin me hai', () => {
    const bar = read('components/FixedTabBar.tsx');
    expect(bar).not.toContain("'/student/message'");
    expect(bar).not.toContain("'/expert/consultation'");
    expect(bar).toContain("goScreen('/admin/message'");
    // Settings/Community tabs waisi hi rehti hain.
    expect(bar).toContain("'/student/buddy-connect'");
    expect(bar).toContain("'/expert/expert-setting'");
    expect(bar).toContain("'/admin/admin-setting'");
  });

  it('Settings screens par wahi ek fixed tab bar hai', () => {
    const routes = read('lib/tabBarRoute.ts');
    expect(routes).toContain("'/student/student-setting'");
    expect(routes).toContain("'/expert/expert-setting'");
    expect(routes).toContain("'/admin/admin-setting'");
    expect(read('app/_layout.tsx')).toContain('<FixedTabBar />');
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

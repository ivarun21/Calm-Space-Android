import * as fs from 'fs';
import * as path from 'path';
import { tabBarRoute } from '../lib/tabBarRoute';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: tab bar sab panel mein ek fixed/stable
// rahe, screen change par naya na khule. Admin Messages par alag
// bar tha, woh bhi unified. Liquid-glass bubble/badge/routes same.
describe('fixed tab bar 2026-12-29', () => {
  it('route se panel aur active tab banta hai', () => {
    expect(tabBarRoute('/student/student-home')).toEqual({ panel: 'student', active: 'home' });
    expect(tabBarRoute('/student/student-home', 'mood')).toEqual({ panel: 'student', active: 'mood' });
    expect(tabBarRoute('/student/student-home', 'peer')).toEqual({ panel: 'student', active: 'peer' });
    expect(tabBarRoute('/student/buddy-connect')).toEqual({ panel: 'student', active: 'community' });
    expect(tabBarRoute('/student/message')).toEqual({ panel: 'student', active: 'messages' });
    expect(tabBarRoute('/expert/expert-home', 'community')).toEqual({ panel: 'expert', active: 'community' });
    expect(tabBarRoute('/expert/consultation')).toEqual({ panel: 'expert', active: 'messages' });
    expect(tabBarRoute('/admin/admin-home', 'community')).toEqual({ panel: 'admin', active: 'community' });
    expect(tabBarRoute('/admin/message')).toEqual({ panel: 'admin', active: 'messages' });
    expect(tabBarRoute('/admin/location')).toEqual({ panel: 'admin', active: 'logs' });
  });

  it('jin screens par bar nahi tha wahan ab bhi nahi', () => {
    expect(tabBarRoute('/student/chat')).toBeNull();
    expect(tabBarRoute('/student/journal')).toBeNull();
    expect(tabBarRoute('/expert/doodle')).toBeNull();
    expect(tabBarRoute('/')).toBeNull();
  });

  it('ek hi bar root layout mein hai, screens mein alag bar nahi', () => {
    expect(read('app/_layout.tsx')).toContain('<FixedTabBar />');
    const screens = [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ];
    for (const file of screens) {
      expect(read(file)).not.toContain('PanelTabBar');
      expect(read(file)).not.toContain('<GlassTabBar');
    }
    expect(fs.existsSync(path.join(root, 'components/FixedTabBar.tsx'))).toBe(false);
  });

  it('bar unmount nahi hota, sirf chhupta hai; bubble/badge same', () => {
    const bar = read('components/FixedTabBar.tsx');
    expect(bar).toContain('hidden={!route}');
    expect(bar).toContain('badge: communityBadge');
    expect(bar).toContain('badge: helpCount + reportCount');
    expect(bar).toContain('badge: unreadMessages');
    const glass = read('components/GlassTabBar.tsx');
    expect(glass).toContain('hidden');
    expect(glass).not.toContain('useFocusEffect');
  });
});

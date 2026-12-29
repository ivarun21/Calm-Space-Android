export type TabPanel = 'student' | 'expert' | 'admin';

export interface TabBarRoute {
  panel: TabPanel;
  active: string;
}

/**
 * Kaunsi screen par fixed tab bar dikhega aur kaunsa tab active
 * hoga (Varun, 29 Dec 2026). Bar ek hi hai, root layout mein
 * hamesha mounted; screen badalne par sirf active tab badalta
 * hai, bar naya nahi khulta. Jin screens par pehle bar nahi tha
 * (chat, journal, doodle, learning...) wahan ab bhi nahi dikhega.
 */
export function tabBarRoute(
  pathname: string,
  tabParam?: string,
): TabBarRoute | null {
  switch (pathname) {
    // Student (Peer bhi yahi panel hai)
    case '/student/student-home':
      return {
        panel: 'student',
        active: tabParam === 'mood' || tabParam === 'peer' ? tabParam : 'home',
      };
    case '/student/peer-screen':
      return { panel: 'student', active: 'peer' };
    case '/student/buddy-connect':
      return { panel: 'student', active: 'community' };
    case '/student/student-setting':
      return { panel: 'student', active: 'setting' };
    case '/student/message':
      return { panel: 'student', active: 'messages' };
    case '/student/emergency':
      return { panel: 'student', active: 'sos' };
    // Expert
    case '/expert/expert-home':
      return {
        panel: 'expert',
        active: tabParam === 'mood' || tabParam === 'community' ? tabParam : 'home',
      };
    case '/expert/expert-setting':
    case '/expert/personal-settings':
      return { panel: 'expert', active: 'settings' };
    case '/expert/consultation':
      return { panel: 'expert', active: 'messages' };
    case '/expert/emergency':
    case '/expert/location':
      return { panel: 'expert', active: 'sos' };
    // Admin
    case '/admin/admin-home':
      return {
        panel: 'admin',
        active: tabParam === 'community' ? 'community' : tabParam === 'logs' ? 'logs' : 'home',
      };
    case '/admin/bookings':
      return { panel: 'admin', active: 'home' };
    case '/admin/message':
      return { panel: 'admin', active: 'messages' };
    case '/admin/admin-setting':
    case '/admin/personal-settings':
    case '/admin/app-settings':
    case '/admin/data-cleanup':
      return { panel: 'admin', active: 'settings' };
    case '/admin/location':
      return { panel: 'admin', active: 'logs' };
    default:
      return null;
  }
}

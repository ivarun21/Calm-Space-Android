import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('moderation location + help tabs 2026-12-26', () => {
  it('Moderation ke andar teeno upper button, har ek par apna number', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("label: 'Reports', count: reportCount");
    expect(home).toContain("label: 'Location', count: locationCount");
    expect(home).toContain("label: 'Help', count: helpCount");
    expect(home).toContain('<UnreadBadge count={tab.count} />');
    // Teeno tab ka content Moderation ke andar hi hai.
    expect(home).toContain('<ContentReports />');
    expect(home).toContain('<AdminLocationContent embedded />');
    expect(home).toContain('<AdminHelpMessages');
  });

  it('badge hook teeno ginti realtime par dobara leta hai', () => {
    const hook = read('lib/useAdminBadges.ts');
    expect(hook).toContain("headCount('help',");
    expect(hook).toContain("headCount('student_locations'");
    expect(hook).toContain("headCount('content_reports'");
    expect(hook).toContain("q.eq('status', 'pending')");
    expect(hook).toContain("event: '*', schema: 'public', table: 'content_reports'");
  });

  it('Help message aaye to Moderation tab par red-dot number, Settings par nahi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("label: 'Moderation'");
    expect(home).toContain('badge: helpCount + reportCount');
    expect(home).not.toContain("label: 'Settings', icon: 'settings', active: false, badge:");
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).toContain("label: 'Moderation'");
    expect(bar).toContain('badge: helpCount + reportCount');
    expect(bar).not.toContain("label: 'Settings', icon: 'settings', active: active === 'settings', badge:");
  });

  it('Location aur Help Settings se uth gaye, baaki Settings waisa hi', () => {
    const settings = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(settings).not.toContain('Manage Location');
    expect(settings).not.toContain('Help Messages');
    expect(settings).not.toContain("from('help')");
    expect(settings).not.toContain('Learning Support');
    expect(settings).toContain('DataCleanupSection');
    expect(settings).toContain('Logout');
  });

  it('Help ka poora kaam naye component me hai', () => {
    const help = read('components/admin/AdminHelpMessages.tsx');
    expect(help).toContain("from('help')");
    expect(help).toContain('Delete help message?');
    expect(help).toContain('AuthorProfilePopup');
    expect(help).toContain("table: 'help'");
  });

  it('Location screen alag route par bhi waisi hi, embedded bhi', () => {
    const location = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(location).toContain('export default function AdminLocation()');
    expect(location).toContain('export function AdminLocationContent');
    expect(location).toContain('Student Locations');
    expect(location).toContain('Mark Inactive');
  });
});

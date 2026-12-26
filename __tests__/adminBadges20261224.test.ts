import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('admin badges 2026-12-24', () => {
  it('Admin home par Help+Reports aur Help Messages card nahi', () => {
    const overview = read('components/admin/AdminOverview.tsx');
    expect(overview).not.toContain('Help + Reports');
    expect(overview).not.toContain('Help Messages');
    expect(overview).not.toContain('Review in Settings');
    // Baaki home waisa hi: System Health, Emergency, announcement.
    expect(overview).toContain('System Health');
    expect(overview).toContain('Emergency Alerts');
  });

  it('badge hook help aur active location ginta hai, realtime par dobara', () => {
    const hook = read('lib/useAdminBadges.ts');
    expect(hook).toContain("headCount('help',");
    expect(hook).toContain("headCount('student_locations'");
    // Location badge = active SOS (Overview wali hi definition).
    expect(hook).toContain('applyActiveSosFilter(q)');
    // Naya aane par bhi, delete/inactive par bhi recount.
    expect(hook).toContain("event: '*', schema: 'public', table: 'help'");
    expect(hook).toContain("event: '*', schema: 'public', table: 'student_locations'");
  });

  it('Moderation tab par help number: home bar aur PanelTabBar dono me', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('useAdminBadges');
    expect(home).toContain("badge: helpCount + reportCount");
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).toContain("panel === 'admin'");
    expect(bar).toContain('badge: helpCount + reportCount');
    // Settings tab par ab badge nahi (Help Moderation me gaya).
    expect(bar).not.toContain("label: 'Settings', icon: 'settings', active: active === 'settings', badge:");
  });

  it('Location aur Help Settings se Moderation me gaye', () => {
    const settings = read('src/features/admin/screens/AdminSettingsScreen.tsx');
    expect(settings).not.toContain('Manage Location');
    expect(settings).not.toContain('Help Messages');
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('AdminLocationContent embedded');
    expect(home).toContain('AdminHelpMessages');
  });
});

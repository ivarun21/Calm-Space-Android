import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Moderation Reports tab (26 Dec 2026)', () => {
  it('tab ka naam Reports hai, Reported Posts nahi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain("label: 'Reports', count: reportCount");
    expect(home).not.toContain("label: 'Reported Posts'");
    expect(home).toContain('<ContentReports />');
  });
  it('community aur user report ek hi list me, bina filter', () => {
    const s = read('components/admin/ContentReports.tsx');
    expect(s).toContain("from('content_reports')");
    expect(s).not.toContain(".eq('target_type'");
    expect(s).toContain("'User report'");
    expect(s).toContain('Community report');
    expect(s).toContain('>Reports</Text>');
  });
  it('Settings me reports nahi hai', () => {
    expect(read('src/features/admin/screens/AdminSettingsScreen.tsx')).not.toContain('ContentReports');
  });
});

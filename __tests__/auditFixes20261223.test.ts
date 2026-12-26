import * as fs from 'fs';
import * as path from 'path';

// 23 Dec audit fix: purani pending/emergency/report rows 100 wali
// cap ke peeche na chhupein, loading par sirf circle dikhe.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('audit fixes 2026-12-23', () => {
  it('expert pending poora aata hai, baaki load-more', () => {
    const s = read('src/features/expert/screens/ExpertClientsScreen.tsx');
    expect(s).toContain(".eq('status', 'pending')");
    expect(s).toContain('Load older requests');
    expect(s).not.toContain('.limit(100)');
  });

  it('emergency location poora aata hai, baaki load-more', () => {
    const s = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(s).toContain('applyActiveSosFilter(supabase');
    expect(s).toContain('Load older locations');
    expect(s).not.toContain('MAX_LOCATIONS');
  });

  it('reports load-more se purani bhi dikhti hain', () => {
    const s = read('components/admin/ContentReports.tsx');
    expect(s).toContain('REPORT_PAGE_SIZE');
    expect(s).toContain('Load older reports');
  });

  it('screen loading par text nahi, sirf circle', () => {
    const files = [
      'components/AutoRetry.tsx',
      'src/features/expert/screens/ExpertClientsScreen.tsx',
      'src/features/admin/screens/AdminLocationScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/student/screens/StudentHomeScreen.tsx',
    ];
    for (const f of files) {
      const visible = read(f).split('\n')
        .filter((line) => !line.includes('accessibilityLabel'))
        .join('\n');
      expect(visible).not.toMatch(/>Loading/);
      expect(visible).not.toContain("'Loading...'");
    }
  });
});

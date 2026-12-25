import * as fs from 'fs';
import * as path from 'path';

// 21 Dec Admin panel deep scan ki raksha: jhoothi success na ho,
// SOS par galat "all clear" na dikhe, error khaali list jaisa na
// lage, private content Admin ko kabhi na dikhe.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('admin panel fix 2026-12-21', () => {
  it('block fallback jhoothi success nahi deta', () => {
    const s = read('lib/adminUpdates.ts');
    expect(s).toContain('notSwitchedOn');
    expect(s).toContain('Blocking is not switched on yet');
  });

  it('SOS card error par all clear nahi bolta', () => {
    const s = read('components/admin/AdminOverview.tsx');
    expect(s).toContain('SOS status unavailable');
    expect(s).not.toContain('latest 50');
  });

  it('reports reopen ho sakte hain, purani reports load-more se dikhti hain', () => {
    const s = read('components/admin/ContentReports.tsx');
    expect(s).toContain('Reopen');
    expect(s).toContain('Load older reports');
    expect(s).not.toContain('.limit(100)');
  });

  it('activity log raw code nahi dikhata', () => {
    const s = read('components/admin/ActivityLogs.tsx');
    expect(s).toContain('Other activity');
    expect(s).not.toContain('latest 500');
  });

  it('comments newest pehle aate hain taaki naye comment dikhen', () => {
    const s = read('src/features/admin/hooks/useAdminCommunity.ts');
    expect(s).toContain('ascending: false');
    expect(s).toContain('commentsError');
  });

  it('role change se pehle confirm step hai', () => {
    const s = read('components/admin/modals/UserTypeModal.tsx');
    expect(s).toContain('Yes, Change Type');
  });

  it('user list error alag se milta hai, khaali list jhooth nahi', () => {
    const s = read('src/features/admin/hooks/useAdminUsers.ts');
    expect(s).toContain('usersError');
  });

  it('admin files private content nahi mangti', () => {
    const files = [
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'components/admin/AdminOverview.tsx',
      'components/admin/ActivityLogs.tsx',
      'components/admin/DataCleanupSection.tsx',
    ];
    for (const f of files) {
      const s = read(f);
      expect(s).not.toContain("from('journal_entries')");
      expect(s).not.toContain("from('gratitude_entries')");
    }
  });
});

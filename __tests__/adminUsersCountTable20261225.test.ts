import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Admin Users count table', () => {
  it('Users section mein Student Expert Peer Admin aur total dikhta hai', () => {
    const screen = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(screen).toContain('<AdminStatsRow stats={stats}');
    const row = read('components/admin/AdminStatsRow.tsx');
    for (const label of ['Students', 'Experts', 'Peers', 'Admin', 'All Users']) {
      expect(row).toContain(`>${label}</Text>`);
    }
    expect(row).toContain('stats.adminCount');
    expect(row).toContain('stats.totalCount');
  });

  it('ginti profiles list se aati hai, Admin bhi total mein hai', () => {
    const hook = read('src/features/admin/hooks/useAdminUsers.ts');
    expect(hook).toContain("adminCount: visibleUsers.filter(u => u.type === 'ADMIN').length");
    expect(hook).toContain('totalCount: visibleUsers.length');
  });
});

import { readFileSync } from 'fs';
import { join } from 'path';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
describe('admin speed 2026-12-25', () => {
  it('activity logs load users and recent page in parallel', () => {
    const s = read('components/admin/ActivityLogs.tsx');
    expect(s).toContain('await Promise.all([usersLoad, recentLoad])');
  });
  it('content reports load names and previews in parallel', () => {
    const s = read('components/admin/ContentReports.tsx');
    expect(s).toContain('const namesLoad =');
    expect(s).toContain('await Promise.all([loadPosts(), loadComments()])');
  });
  it('sos locations load emergency and regular in parallel', () => {
    const s = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(s).toContain('const [emergency, regular] = await Promise.all([');
  });
});

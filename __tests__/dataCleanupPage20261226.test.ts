import * as fs from 'fs';
import * as path from 'path';
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('Data Cleanup apna page (26 Dec 2026)', () => {
  it('App Settings page me App Update Settings aur Data Cleanup button', () => {
    const s = read('src/features/admin/screens/AdminAppSettingsScreen.tsx');
    expect(s).toContain('AppVersionSettingsSection');
    expect(s).toContain("router.push('/admin/data-cleanup'");
    expect(s).not.toContain('Learning Support');
    expect(s).not.toContain('DataCleanupSection');
  });
  it('Data Cleanup page me poora cleanup section', () => {
    const s = read('src/features/admin/screens/AdminDataCleanupScreen.tsx');
    expect(s).toContain('<DataCleanupSection />');
    expect(s).toContain('Data Cleanup');
    expect(s).toContain('isVerifiedAdminAccount');
  });
  it('dono route file maujood', () => {
    expect(read('app/admin/(settings)/app-settings.tsx')).toContain('AdminAppSettingsScreen');
    expect(read('app/admin/(settings)/data-cleanup.tsx')).toContain('AdminDataCleanupScreen');
  });
});

import fs from 'fs';
import path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('admin role change + exact location (20 Dec 2026)', () => {
  it('is_admin pehchan Admin account email se bhi hoti hai', () => {
    const sql = read('supabase/migrations/20261220_admin_role_change_fix.sql');
    expect(sql).toContain('calmspaces.admin@sgtuniversity.org');
    expect(sql).toContain('admin_set_user_role');
    expect(sql).toContain('guard_profile_type');
  });

  it('SOS location Highest accuracy se aati hai, kamzor fix par dobara', () => {
    const src = read('lib/emergencyLocationSharing.ts');
    expect(src).toContain('Location.Accuracy.Highest');
    expect(src).toContain('EMERGENCY_EXACT_ACCURACY_METERS = 50');
    expect(src).not.toContain('Location.Accuracy.High }');
  });

  it('Open Maps exact coordinates par khulta hai', () => {
    const src = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(src).toContain('latitude.toFixed(7)');
    expect(src).toContain('google.com/maps/search/?api=1&query=');
  });
});

import fs from 'fs';
import path from 'path';
import {
  isAuthorizedLocationViewer,
  isConfirmedLocationDeletion,
} from '@/lib/adminLocationSafety';
import { can } from '@/lib/rbac';
import { tabBarRoute } from '@/lib/tabBarRoute';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Expert Home Support mein Admin jaisa Location
// feature — SOS shared location, action/delete, same UI.
describe('expert SOS location 2026-12-29', () => {
  it('sirf asal Expert/Admin apne panel mein location dekh sakta hai', () => {
    expect(isAuthorizedLocationViewer('e', { id: 'e', type: 'EXPERT' }, 'EXPERT')).toBe(true);
    expect(isAuthorizedLocationViewer('a', { id: 'a', type: 'ADMIN' }, 'ADMIN')).toBe(true);
    expect(isAuthorizedLocationViewer('s', { id: 's', type: 'STUDENT' }, 'EXPERT')).toBe(false);
    expect(isAuthorizedLocationViewer('p', { id: 'p', type: 'PEER' }, 'EXPERT')).toBe(false);
    expect(isAuthorizedLocationViewer('e', { id: 'x', type: 'EXPERT' }, 'EXPERT')).toBe(false);
    expect(can('EXPERT', 'sos:view-locations')).toBe(true);
    expect(can('EXPERT', 'sos:manage-locations')).toBe(true);
    expect(can('STUDENT', 'sos:view-locations')).toBe(false);
    expect(can('PEER', 'sos:manage-locations')).toBe(false);
  });

  it('Expert Support mein Location tile aur route hai, Student mein nahi', () => {
    const support = read('src/features/shared/screens/SupportScreen.tsx');
    expect(support).toContain("area === 'expert'");
    expect(support).toContain("router.push('/expert/location' as Href)");
    expect(support).toContain('accessibilityLabel="Location"');
    const route = read('app/expert/(support)/location.tsx');
    expect(route).toContain('ExpertLocationScreen');
    const screen = read('src/features/expert/screens/ExpertLocationScreen.tsx');
    expect(screen).toContain('<AdminLocationContent viewerRole="EXPERT" />');
    expect(tabBarRoute('/expert/location')).toEqual({ panel: 'expert', active: 'sos' });
  });

  it('Admin wali hi UI par Open Maps, Mark Inactive aur Delete hai', () => {
    const location = read('src/features/admin/screens/AdminLocationScreen.tsx');
    expect(location).toContain('Student Locations');
    expect(location).toContain('Open Maps');
    expect(location).toContain('Mark Inactive');
    expect(location).toContain('Delete location?');
    expect(location).toContain(".from('student_locations')\n        .delete()");
    expect(location).toContain('isConfirmedLocationDeletion(data, locationId)');
    expect(isConfirmedLocationDeletion({ id: '7' }, 7)).toBe(true);
    expect(isConfirmedLocationDeletion(null, 7)).toBe(false);
  });

  it('database migration Expert/Admin ko select/update/delete deti hai', () => {
    const sql = read('supabase/migrations/20261229_expert_sos_location_access.sql');
    expect(sql).toContain("type::text in ('EXPERT', 'ADMIN')");
    expect(sql).toContain('student_locations_select_expert_admin');
    expect(sql).toContain('student_locations_update_expert_admin');
    expect(sql).toContain('student_locations_delete_own_or_expert_admin');
    expect(sql).not.toContain("'STUDENT'");
    expect(sql).not.toContain("'PEER'");
  });
});

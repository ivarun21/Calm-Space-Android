import {
  isVerifiedAdminAccount,
  isAllowedAdminRoleChange,
  isConfirmedAdminRoleUpdate,
  normalizeAdminRequestStatus,
} from '@/lib/adminAccountSafety';

describe('admin identity and role change safeguards', () => {
  it('requires a matching authenticated ADMIN account', () => {
    const admin = 'calmspaces.admin@sgtuniversity.org';
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'ADMIN', email: admin }, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'b', { id: 'a', type: 'ADMIN', email: admin }, admin)).toBe(false);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'STUDENT', email: 'x@sgtuniversity.org' })).toBe(false);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'b', type: 'ADMIN', email: admin }, admin)).toBe(false);
    expect(isVerifiedAdminAccount(null, null, { id: 'a', type: 'ADMIN', email: admin }, admin)).toBe(false);
    // Sirf type ADMIN kaafi nahi: dusra account Admin nahi banta.
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'ADMIN' })).toBe(false);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'ADMIN', email: 'x@sgtuniversity.org' }, 'x@sgtuniversity.org')).toBe(false);
  });
  it('admin account role switch ke baad bhi email se pehchana jata hai', () => {
    const admin = 'calmspaces.admin@sgtuniversity.org';
    // Panel check ke liye type Student karne ke baad bhi Admin
    // panel se dusro ka role badalna chahiye (server is_admin()
    // bhi yahi pehchan use karta hai).
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'STUDENT', email: admin }, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'EXPERT', email: admin }, admin)).toBe(true);
    // Profile email Admin ho par auth email dusra ho to nahi.
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'STUDENT', email: admin }, 'x@sgtuniversity.org')).toBe(false);
    // Asal Admin auth email hi kaafi hai: profile load na ho ya
    // uski email purani/khaali ho, Overview phir bhi khulega.
    expect(isVerifiedAdminAccount('a', 'a', null, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'a', undefined, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'ADMIN' }, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'a', { id: 'a', type: 'STUDENT', email: 'x@sgtuniversity.org' }, admin)).toBe(true);
    expect(isVerifiedAdminAccount('a', 'b', { id: 'a', type: 'STUDENT', email: admin }, admin)).toBe(false);
  });
  it('rejects self-demotion and invalid target roles', () => {
    expect(isAllowedAdminRoleChange('a', 'b', 'PEER')).toBe(true);
    expect(isAllowedAdminRoleChange('a', 'b', 'EXPERT')).toBe(true);
    expect(isAllowedAdminRoleChange('a', 'b', 'ADMIN')).toBe(false);
    expect(isAllowedAdminRoleChange('a', 'a', 'STUDENT')).toBe(false);
    expect(isAllowedAdminRoleChange('a', 'b', 'SUPERUSER')).toBe(false);
    expect(isAllowedAdminRoleChange(null, 'b', 'STUDENT')).toBe(false);
  });
  it('does not claim success without the updated role row', () => {
    expect(isConfirmedAdminRoleUpdate({ id: 'b', type: 'EXPERT' }, 'b', 'EXPERT')).toBe(true);
    expect(isConfirmedAdminRoleUpdate(null, 'b', 'EXPERT')).toBe(false);
    expect(isConfirmedAdminRoleUpdate({ id: 'c', type: 'EXPERT' }, 'b', 'EXPERT')).toBe(false);
    expect(isConfirmedAdminRoleUpdate({ id: 'b', type: 'STUDENT' }, 'b', 'EXPERT')).toBe(false);
  });
});

describe('admin request status badge', () => {
  it('only shows a real status from the profile row', () => {
    expect(normalizeAdminRequestStatus('approved')).toBe('approved');
    expect(normalizeAdminRequestStatus(' Pending ')).toBe('pending');
    expect(normalizeAdminRequestStatus('rejected')).toBe('rejected');
    // No fabricated APPROVED badge when the row has no status.
    expect(normalizeAdminRequestStatus(undefined)).toBeNull();
    expect(normalizeAdminRequestStatus(null)).toBeNull();
    expect(normalizeAdminRequestStatus('active')).toBeNull();
  });
});

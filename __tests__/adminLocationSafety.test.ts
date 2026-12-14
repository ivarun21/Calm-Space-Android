import {
  isAuthorizedAdminLocationViewer,
  isValidLocationCoordinates,
  isConfirmedLocationDeactivation,
} from '@/lib/adminLocationSafety';

describe('admin location safeguards', () => {
  it('restricts location access to the authenticated ADMIN profile', () => {
    expect(isAuthorizedAdminLocationViewer('a', { id: 'a', type: 'ADMIN' })).toBe(true);
    expect(isAuthorizedAdminLocationViewer('a', { id: 'b', type: 'ADMIN' })).toBe(false);
    expect(isAuthorizedAdminLocationViewer('a', { id: 'a', type: 'STUDENT' })).toBe(false);
    expect(isAuthorizedAdminLocationViewer(null, { id: 'a', type: 'ADMIN' })).toBe(false);
  });

  it('validates map coordinates', () => {
    expect(isValidLocationCoordinates(28.61, 77.2)).toBe(true);
    expect(isValidLocationCoordinates(-91, 77.2)).toBe(false);
    expect(isValidLocationCoordinates(28.61, 181)).toBe(false);
    expect(isValidLocationCoordinates(NaN, 77.2)).toBe(false);
  });

  it('requires confirmed inactive status for the requested row', () => {
    expect(isConfirmedLocationDeactivation({ id: 2, status: 'inactive' }, 2)).toBe(true);
    expect(isConfirmedLocationDeactivation(null, 2)).toBe(false);
    expect(isConfirmedLocationDeactivation({ id: 3, status: 'inactive' }, 2)).toBe(false);
    expect(isConfirmedLocationDeactivation({ id: 2, status: 'active' }, 2)).toBe(false);
  });
});

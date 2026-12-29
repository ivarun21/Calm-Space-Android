import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Pending Bookings box se nayi page khule,
// wahan Recent bookings + Filter (sab status) + Search ho.
// Home par Recent bookings/Filter/Search na ho.
describe('admin bookings page 2026-12-29', () => {
  it('pending box nayi page kholta hai, home par list nahi', () => {
    const overview = read('components/admin/AdminOverview.tsx');
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(overview).toContain('onPress={onOpenBookings}');
    expect(overview).toContain('if (bookingsOnly) return');
    expect(overview).not.toContain('Tap to filter below');
    expect(home).toContain("router.push('/admin/bookings'");
  });
  it('nayi page par recent, filter sab status aur search hai', () => {
    const page = read('src/features/admin/screens/AdminBookingsScreen.tsx');
    const overview = read('components/admin/AdminOverview.tsx');
    expect(page).toContain('bookingsOnly');
    expect(page).toContain('initialStatusFilter="pending"');
    expect(overview).toContain('Recent bookings');
    expect(overview).toContain('BOOKING_STATUS_FILTERS');
    expect(overview).toContain('Search student or expert...');
  });
});

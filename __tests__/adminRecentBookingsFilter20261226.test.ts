import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Varun 26 Dec: Admin Recent Bookings ke side mein Filter button,
// All/Pending wali chips row hata kar saare status usi menu mein.
describe('admin recent bookings filter button', () => {
  const overview = read('components/admin/AdminOverview.tsx');

  it('Recent bookings heading ke side mein Filter button hai', () => {
    expect(overview).toContain('Recent bookings</Text>');
    expect(overview).toContain('name="funnel-outline"');
    expect(overview).toContain(
      'accessibilityLabel={`Filter bookings, currently ${selectedFilterLabel}`}',
    );
    expect(overview).toContain('onPress={() => setShowFilterMenu(true)}');
  });

  it('chips row nahi hai, saare status filter menu mein hain', () => {
    expect(overview).not.toContain('styles.chips');
    expect(overview).not.toContain('styles.chip');
    expect(overview).toContain('visible={showFilterMenu}');
    expect(overview).toContain('BOOKING_STATUS_FILTERS.map');
    expect(overview).toContain('setStatusFilter(option.value)');
    expect(overview).toContain('setShowFilterMenu(false)');
  });

  it('Pending Bookings card se pending filter lagna waise hi hai', () => {
    expect(overview).toContain("onPress={() => setStatusFilter('pending')}");
  });
});

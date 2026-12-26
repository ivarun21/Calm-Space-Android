import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Varun 26 Dec: Peer page par My Clients ke side mein Filter button,
// All/Pending wali row hata kar saare filter usi button ke menu mein,
// uske side mein Schedule, aur neeche wala Schedule button gaya.
describe('peer page filter button aur schedule side mein', () => {
  const peer = read('src/features/student/screens/PeerScreen.tsx');
  const clients = read('src/features/student/screens/PeerClientsScreen.tsx');

  it('My Clients heading ke side mein Filter aur Schedule dono hain', () => {
    expect(clients).toContain('My Clients</Text>');
    expect(clients).toContain('{filterAndScheduleButtons}');
    expect(clients).toContain('name="funnel-outline"');
    expect(clients).toContain('accessibilityLabel={`Filter clients, currently ${selectedFilterLabel}`}');
    expect(clients).toContain('accessibilityLabel="Schedule"');
    expect(clients).toContain('name="calendar-outline"');
  });

  it('All/Pending wali row nahi hai, saare filter menu mein hain', () => {
    expect(clients).not.toContain('filterContainer');
    expect(clients).not.toContain('filterTab');
    expect(clients).not.toContain('{/* Filter Tabs */}');
    for (const label of ['All', 'Pending', 'Approved', 'Rejected', 'Completed']) {
      expect(clients).toContain(`label: '${label}'`);
    }
    expect(clients).toContain('visible={showFilterMenu}');
    expect(clients).toContain('setSelectedFilter(option.value)');
  });

  it('neeche wala Schedule circle Peer page se gaya', () => {
    expect(peer).not.toContain('scheduleCircle');
    expect(peer).not.toContain('GLASS_TAB_BAR_SPACE');
    expect(clients).toContain('/student/peer-schedule');
  });
});

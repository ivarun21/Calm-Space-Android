import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('peer page: My Clients yahi, Filter aur Schedule side mein', () => {
  const peer = read('src/features/student/screens/PeerScreen.tsx');
  const clients = read('src/features/student/screens/PeerClientsScreen.tsx');

  it('My Clients ka button nahi, page Peer page par hi dikhta hai', () => {
    expect(peer).toContain('<PeerClientsPage embedded />');
    expect(peer).not.toContain('/student/peer-clients');
    expect(peer).not.toContain('accessibilityLabel="My Clients"');
    expect(peer).not.toContain('View and manage your client sessions');
  });

  it('neeche wala Schedule circle nahi hai, Schedule My Clients ke side mein hai', () => {
    expect(peer).not.toContain('scheduleCircle');
    expect(clients).toContain('accessibilityLabel="Schedule"');
    expect(clients).toContain('/student/peer-schedule');
  });

  it('embedded clients apna header/back nahi dikhata, standalone route waisa hi hai', () => {
    expect(clients).toContain('embeddedHeading');
    expect(clients).toContain('title="My Clients"');
    expect(clients).toContain('paddingBottom: embedded ? 124 : 20');
  });
});

describe('mood calendar centered in every panel', () => {
  it('calendar centers itself without margin overflow', () => {
    const cal = read('components/student/MoodCalendar.tsx');
    expect(cal).toContain("alignSelf: 'center'");
    expect(cal).toContain('maxWidth: 560');
    expect(cal).not.toContain('margin: 10');
  });

  it('student/peer mood tab centers content', () => {
    const home = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(home).toContain("alignItems: 'center', justifyContent: 'center'");
  });

  it('expert mood tab upar se shuru hota hai, notification bar se chipka nahi', () => {
    const expert = read('components/expert/ExpertMoodTab.tsx');
    expect(expert).toContain("alignItems: 'center', justifyContent: 'flex-start'");
    expect(expert).toContain('paddingTop: insets.top + 28');
  });
});

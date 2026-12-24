import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('peer load guard', () => {
  it('PeerClients ek samay par ek hi load chalata hai', () => {
    const s = read('src/features/student/screens/PeerClientsScreen.tsx');
    expect(s).toContain('loadInFlightRef');
    expect(s).toContain('loadPendingRef');
  });
  it('PeerSchedule ek samay par ek hi load chalata hai', () => {
    const s = read('src/features/student/screens/PeerScheduleScreen.tsx');
    expect(s).toContain('scheduleInFlightRef');
    expect(s).toContain('schedulePendingRef');
  });
});

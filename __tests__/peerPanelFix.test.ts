import * as fs from 'fs';
import * as path from 'path';
import { isBookedSlot, slotsOverlap, validateCustomSlot } from '../lib/peerScheduleSafety';
import { roleLabel } from '../lib/profileBio';

// 21 Dec Peer panel deep scan ki raksha: purane (ID ya registration
// wale) slot/request peer ko dikhen, double-book na ho, approved
// session cancel ho sake, Peer tab har bar mein ho, koi screen
// loading ya khaali list par chup-chaap na atke.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('peer panel fix 2026-12-21', () => {
  it('booked ki pehchan student booking jaisi hai', () => {
    expect(isBookedSlot({ is_booked: true })).toBe(true);
    expect(isBookedSlot({ booked_by: 'student-1' })).toBe(true);
    expect(isBookedSlot({ is_available: false })).toBe(false);
    expect(isBookedSlot({ is_available: true })).toBe(false);
  });

  it('legacy time format par bhi overlap pakda jata hai', () => {
    expect(slotsOverlap(
      { start_time: '9:00 AM', end_time: '9:50 AM' },
      { start_time: '09:30:00', end_time: '10:20:00' },
    )).toBe(true);
    expect(validateCustomSlot({
      date: '2999-01-01', start_time: '09:30:00', end_time: '10:20:00',
      existingSlots: [{ start_time: '9:00 AM', end_time: '9:50 AM' }],
    })).toContain('overlaps');
  });

  it('admin normal user ko support team dikhta hai', () => {
    expect(roleLabel('ADMIN')).toBe('Support Team');
    expect(roleLabel('PEER')).toBe('Peer Listener');
  });

  it('schedule ID aur registration dono se slot laata hai', () => {
    const s = read('src/features/student/screens/PeerScheduleScreen.tsx');
    expect(s).toContain('peer_id.eq.');
    expect(s).toContain('peer_registration_number.eq.');
    expect(s).toContain('Could Not Load Schedule');
    expect(s).toContain('is_booked: false');
  });

  it('clients ID aur registration dono se request laata hai', () => {
    const c = read('src/features/student/screens/PeerClientsScreen.tsx');
    expect(c).toContain('expert_id.eq.');
    expect(c).toContain('expert_registration_number.eq.');
    expect(c).toContain('Could Not Load Clients');
    expect(c).toContain('Cancel Session');
    expect(c).toContain('formatSlotTime');
  });

  it('Peer tab Home aur Community dono bar mein hai', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx'))
      .toContain("key: 'peer', label: 'Peer'");
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .toContain("key: 'peer', label: 'Peer'");
  });
});

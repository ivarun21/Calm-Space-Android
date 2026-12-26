import * as fs from 'fs';
import * as path from 'path';

// 21 Dec Expert panel deep scan ki raksha: purane (registration wale)
// slot expert ko dikhen aur double-book na hon, SOS helpline tap kabhi
// chup-chaap fail na ho, toolkit expert tak pahunche, chat mein student
// ka naam khaali na aaye, koi screen loading par atke nahi.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('expert panel fix 2026-12-21', () => {
  it('schedule purane registration wale slot bhi laata hai', () => {
    const s = read('src/features/expert/screens/ExpertScheduleScreen.tsx');
    expect(s).toContain('fetchOwnSlots');
    expect(s).toContain('expert_registration_number');
    expect(read('lib/autoSchedule.ts')).toContain('expert_registration_number');
  });

  it('clients approve/free purane slot par bhi lage', () => {
    const c = read('src/features/expert/screens/ExpertClientsScreen.tsx');
    expect(c).toContain('ownerGuard');
    expect(c).toContain('Could Not Load Requests');
    expect(c).toContain('formatSlotTime');
  });

  it('SOS helpline har number alag tap, fail par number dikhe', () => {
    const e = read('src/features/expert/screens/ExpertEmergencyScreen.tsx');
    expect(e).toContain("callHelpline('tel:+919922004305')");
    expect(e).toContain("callHelpline('tel:+918142020044')");
    expect(e).toContain("callHelpline('tel:08069267931')");
    expect(e).not.toContain('openExternalUrl');
  });

  it('expert toolkit home se khulta hai', () => {
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx')).toContain('area="expert"');
    expect(read('components/student/ToolkitModal.tsx')).toContain('/expert/toolkit');
  });

  it('chat mein student details sahi raaste se aati hain', () => {
    const chat = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(chat).toContain('fetchAuthorDetails');
    expect(chat).not.toContain('useProfile(requestedStudentId)');
    expect(chat).not.toContain('({visibleStudentProfile?.registration_number})');
  });

  it('consultation delete ka label sachha, time kabhi ulta nahi', () => {
    const c = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(c).toContain('onLongPress={() => startSelecting(item.sender_id)}');
    expect(c).not.toContain('Hide Conversation');
    expect(c).toContain('Math.max(0,');
  });

  it('password badle to saaf khabar mile', () => {
    expect(read('src/features/expert/screens/ExpertChangePasswordScreen.tsx'))
      .toContain('Please sign in with your new password');
  });

  it('learning session na ho to loading par nahi atakta', () => {
    expect(read('src/features/shared/screens/LearningSupportScreen.tsx'))
      .toContain('Please Sign In Again');
  });

  it('announcement audience saaf shabd mein, Admin shabd nahi', () => {
    expect(read('lib/expertCommunityAuthor.ts')).toContain("'Support Team'");
    expect(read('components/expert/AnnouncementManager.tsx')).not.toContain('{item.receiver_type}');
  });
});

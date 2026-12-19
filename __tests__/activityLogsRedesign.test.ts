// Admin Activity Logs redesign (19 Dec 2026): per-user boxes,
// details + activity sections, and a hard privacy rule — private
// content is never queried or logged, only the action and, for
// messages, who the other user was.
import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('activity logs per-user redesign', () => {
  const logs = read('components/admin/ActivityLogs.tsx');

  it('list mein har user ka box, sirf naam aur email', () => {
    expect(logs).toContain('userBox');
    expect(logs).toContain('{user.name}');
    expect(logs).toContain('{user.email}');
    expect(logs).toContain('setSelectedId(user.id)');
  });

  it('click par do section: User Details aur Activity', () => {
    expect(logs).toContain('User Details');
    expect(logs).toContain('>Activity<');
    for (const label of ['Registration number', 'Phone', 'Role', 'Faculty', 'Email']) {
      expect(logs).toContain(label);
    }
  });

  it('private content kabhi query nahi hota', () => {
    // Messages/journal/mood tables is screen se kabhi nahi padhe jaate.
    expect(logs).not.toContain("from('messages')");
    expect(logs).not.toContain("from('journal_entries')");
    expect(logs).not.toContain("from('mood_entries')");
    // Announcement ka title bhi content hai, ab nahi dikhta.
    expect(logs).not.toContain('details?.title');
  });

  it('message activity mein sirf dusra user, text nahi', () => {
    expect(logs).toContain("row.action === 'message.send'");
    expect(logs).toContain('partner_name');
  });

  it('safe logging major actions par hai, bina content ke', () => {
    const chat = read('src/features/student/screens/ChatScreen.tsx');
    expect(chat).toContain("recordAudit('message.send'");
    expect(chat).not.toMatch(/recordAudit\('message\.send'[^)]*text/);
    const expertChat = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(expertChat).toContain("recordAudit('message.send'");
    const booking = read('src/features/student/hooks/useStudentBooking.ts');
    expect(booking).toContain("recordAudit('booking.create'");
    expect(booking).not.toMatch(/recordAudit\('booking\.create'[^)]*reason/);
    const community = read('src/features/community/hooks/useCommunity.ts');
    expect(community).toContain("recordAudit('community.post'");
    expect(community).not.toMatch(/recordAudit\('community\.post'[^)]*draft/);
    const mood = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(mood).toContain("recordAudit('mood.save'");
    const journal = read('src/features/student/screens/JournalScreen.tsx');
    expect(journal).toContain("recordAudit('journal.save'");
    expect(journal).toContain('journalLoggedRef');
  });

  it('naye action labels hain', () => {
    const integrity = read('lib/integrity.ts');
    for (const label of ['Message sent', 'Session booked', 'Community post shared', 'Mood saved', 'Journal entry saved']) {
      expect(integrity).toContain(label);
    }
  });
});

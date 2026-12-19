// Admin Activity Logs redesign (19 Dec 2026): per-user boxes,
// details + activity sections, and a hard privacy rule — private
// content is never queried or logged, only the action and, for
// messages, who the other user was.
import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('activity logs per-user redesign', () => {
  const logs = read('components/admin/ActivityLogs.tsx');

  it('list mein 3 column square grid, sirf naam aur email', () => {
    expect(logs).toContain('styles.grid');
    expect(logs).toContain("width: '31.5%'");
    expect(logs).toContain('aspectRatio: 1');
    expect(logs).toContain('{user.name}');
    expect(logs).toContain('{user.email}');
    expect(logs).toContain('setSelectedId(user.id)');
  });

  it('delete options hain aur ek-mahina rule UI mein hai', () => {
    expect(logs).toContain('Pichhle 7 din delete');
    expect(logs).toContain('Date range delete');
    expect(logs).toContain('Custom delete');
    expect(logs).toContain('Ek mahine se nayi activity delete nahi ho sakti');
    expect(logs).toContain('admin_delete_old_activity_logs');
    expect(logs).toContain('days < 31');
  });

  it('DB migration auto-delete band karti hai aur rule lagati hai', () => {
    const sql = read('supabase/migrations/20261219_activity_logs_manual_delete.sql');
    expect(sql).toContain('cron.unschedule');
    expect(sql).toContain('drop function if exists public.purge_old_activity_logs()');
    expect(sql).toContain("created_at < now() - interval '1 month'");
    expect(sql).toContain('Only an admin can delete activity logs');
    // log_activity ke naye version mein delete nahi hai
    const logger = sql.slice(sql.indexOf('create or replace function public.log_activity'),
      sql.indexOf('revoke all on function public.log_activity'));
    expect(logger).not.toContain('delete from public.audit_log');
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

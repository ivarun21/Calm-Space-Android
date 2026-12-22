// Admin Activity Logs redesign (19 Dec 2026): per-user boxes,
// details + activity sections, and a hard privacy rule — private
// content is never queried or logged, only the action and, for
// messages, who the other user was.
import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('activity logs per-user redesign', () => {
  const logs = read('components/admin/ActivityLogs.tsx');

  it('list mein 3 column grid, sirf naam aur email', () => {
    expect(logs).toContain('styles.grid');
    expect(logs).toContain("width: '31.5%'");
    // Bandha aspectRatio text ko overlap karata tha; unchai ab
    // content ke hisaab se badhti hai.
    expect(logs).toContain('minHeight: 136');
    expect(logs).not.toContain('aspectRatio: 1');
    expect(logs).toContain('{user.name}');
    expect(logs).toContain('{user.email}');
    expect(logs).toContain('setSelectedId(user.id)');
  });

  it('only two delete options in English, one-month rule in UI', () => {
    expect(logs).toContain('Delete all older than one month');
    expect(logs).toContain('Delete date range');
    expect(logs).not.toContain('Delete last 7 days');
    expect(logs).not.toContain('Custom delete');
    expect(logs).not.toContain('customDays');
    expect(logs).toContain('Activity newer than one month cannot be deleted');
    expect(logs).toContain('admin_delete_old_activity_logs');
  });

  it('logs screen text is English only, no Hindi/Hinglish', () => {
    for (const hindi of ['Purani', 'Pichhle', 'mahine', 'karein', 'nahi ho sakta',
      'Ho gaya', 'Date sahi likho', 'Jaise 60', 'Chuni hui']) {
      expect(logs).not.toContain(hindi);
    }
  });

  it('delete outside is for all users, inside only that user', () => {
    expect(logs).toContain('Delete Old Activity (All Users)');
    expect(logs).toContain("Delete This User's Old Activity");
    expect(logs).toContain('renderDeleteSection(null, null)');
    expect(logs).toContain('renderDeleteSection(selected.id, selected.name)');
    expect(logs).toContain('p_user_id: userId');
    expect(logs).toContain('This deletes activity for all users');
    expect(logs).toContain("only ${userName ?? 'this user'}'s activity");
  });

  it('DB migration auto-delete band karti hai aur rule lagati hai', () => {
    const sql = read('supabase/migrations/20261219_activity_logs_manual_delete.sql');
    expect(sql).toContain('cron.unschedule');
    expect(sql).toContain('drop function if exists public.purge_old_activity_logs()');
    expect(sql).toContain("created_at < now() - interval '1 month'");
    expect(sql).toContain('Only an admin can delete activity logs');
    expect(sql).toContain('p_user_id uuid default null');
    expect(sql).toContain('p_user_id is null or actor_id = p_user_id');
    // log_activity ke naye version mein delete nahi hai
    const logger = sql.slice(sql.indexOf('create or replace function public.log_activity'),
      sql.indexOf('revoke all on function public.log_activity'));
    expect(logger).not.toContain('delete from public.audit_log');
  });

  it('click par do section: User Details aur Activity', () => {
    expect(logs).toContain('User Details');
    expect(logs).toContain('>Activity (latest 500)<');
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

  it('From/To par click se calendar khulta hai, typing nahi', () => {
    expect(logs).toContain("setPickerTarget('from')");
    expect(logs).toContain("setPickerTarget('to')");
    expect(logs).toContain('DatePickerModal');
    expect(logs).toContain('Select From date');
    expect(logs).toContain('Select To date');
    expect(logs).not.toContain('parseDay');
    expect(logs).not.toContain('placeholder="From"');
    expect(logs).not.toContain('placeholder="To"');
    const picker = read('components/DatePickerModal.tsx');
    expect(picker).toContain('Previous month');
    expect(picker).toContain('Next month');
    expect(picker).toContain('onPick(new Date(year, month, day))');
    // Future dates pick nahi hoti, text English only.
    expect(picker).toContain('disabled={future}');
    expect(picker).toContain('Cancel');
  });
});

import * as fs from 'fs';
import * as path from 'path';

const sql = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'migrations',
    '20261221_community_expert_student_details.sql'),
  'utf8',
);

describe('community + expert student details', () => {
  it('feed har login user ko khulti hai, naam sirf expert/admin ko', () => {
    expect(sql).toContain('create or replace view public.community_feed');
    expect(sql).toContain('alter view public.community_feed set (security_invoker = false)');
    expect(sql).toContain('grant select on public.community_feed to authenticated');
    expect(sql).toContain('case when public.is_expert_or_admin()');
  });

  it('expert sabhi student details padh sakta hai, gupt column nahi', () => {
    expect(sql).toContain('get_student_details_for_expert');
    expect(sql).toContain("p.type::text in ('STUDENT', 'PEER')");
    expect(sql).not.toContain('date_of_birth');
    expect(sql).not.toContain('recovery_pin_hash');
  });

  it('private data expert ko band rehta hai', () => {
    for (const table of ['messages', 'journal_entries', 'gratitude_entries',
      'mood_entries', 'help', 'student_locations']) {
      expect(sql).toContain(`'${table}'`);
    }
    expect(sql).toContain('as restrictive for select');
  });
});

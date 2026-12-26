import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('database hardening safe', () => {
  it('community media signed URL se dikhta hai, public se nahi', () => {
    for (const f of [
      'components/expert/ExpertCommunityTab.tsx',
      'components/admin/CommunityPostCard.tsx',
      'src/features/student/screens/BuddyConnectScreen.tsx',
    ]) {
      const s = read(f);
      expect(s).toContain('SignedCommunity');
      expect(s).not.toContain('source={{ uri: item.media_url }}');
      expect(s).not.toContain('source={{ uri: post.media_url }}');
    }
    expect(read('lib/signedStorageUrl.ts')).toContain('createSignedUrl');
    expect(read('api/Resources.ts')).toContain('resolveSignedStorageUrl');
    expect(read('api/Resources.ts')).not.toContain('getPublicUrl');
  });

  it('profiles select star nahi, saaf column list hai', () => {
    const s = read('api/Profile.ts');
    expect(s).toContain('OWN_PROFILE_COLUMNS');
    expect(s).not.toContain('.select("*")');
    expect(s).not.toContain('.select()');
  });

  it('safe SQL login guard aur authenticated RPC bachata hai', () => {
    const sql = read('supabase/migrations/20261220_database_hardening.sql');
    expect(sql).toContain('login_block_status');
    expect(sql).toContain('record_login_attempt');
    expect(sql).toContain('check_phone_exists');
    expect(sql).toContain('grant execute on function %s to authenticated');
    expect(sql).toContain('pg_views');
    expect(sql).toContain("update storage.buckets set public = false");
  });
});

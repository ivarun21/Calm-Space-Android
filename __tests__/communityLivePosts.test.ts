import { readFileSync } from 'fs';
import { join } from 'path';

// Nayi community post har panel me apne aap dikhe, refresh dabana
// na pade: realtime ke saath 15 second ka poll fallback bhi ho,
// taaki socket band/miss ho jaye tab bhi post aa jaye.
const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');

describe('community nayi post apne aap', () => {
  it('student/peer community me realtime aur poll fallback hai', () => {
    const source = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(source).toContain("table: 'community_post'");
    expect(source).toContain('15_000');
    expect(source).toContain("invalidateQueries({ queryKey: ['community_posts', id] })");
  });

  it('expert community me realtime, reconnect refresh aur poll fallback hai', () => {
    const source = read('components/expert/ExpertCommunityTab.tsx');
    expect(source).toContain("table: 'community_post'");
    expect(source).toContain("status === 'SUBSCRIBED'");
    expect(source).toContain('15_000');
  });

  it('support team community me realtime aur chup chaap poll fallback hai', () => {
    const source = read('src/features/admin/hooks/useAdminCommunity.ts');
    expect(source).toContain("table: 'community_post'");
    expect(source).toContain('fetchPosts(0, true)');
    expect(source).toContain('15_000');
  });
});

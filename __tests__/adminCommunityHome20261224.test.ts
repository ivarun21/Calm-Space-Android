import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('admin home community posts 2026-12-24', () => {
  it("Today's Sessions card gaya, usi jagah Community Posts button badge ke saath", () => {
    const overview = read('components/admin/AdminOverview.tsx');
    expect(overview).not.toContain("Today's Sessions");
    expect(overview).not.toContain('Pending + approved');
    expect(overview).toContain('Community Posts');
    expect(overview).toContain('onPress={onOpenCommunityPosts}');
    expect(overview).toContain('<UnreadBadge count={communityBadge} />');
    // Pehla card Pending Bookings waisa hi, dusra Community Posts.
    expect(overview.indexOf('Pending Bookings'))
      .toBeLessThan(overview.indexOf('Community Posts'));
  });

  it('Moderation me Community Posts tab nahi, sirf Reported Posts aur Phone Updates', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain(
      "[['reports', 'Reported Posts'], ['phones', 'Phone Updates']]",
    );
    expect(home).not.toContain("['posts', 'Community Posts']");
  });

  it('home button click par saari posts khulti hain aur badge reset hota hai', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('communityBadge={communityBadge}');
    expect(home).toContain("setModerationTab('posts')");
    // Posts list ab bhi wahi FlatList hai jo Moderation tab me thi.
    expect(home).toContain('data={posts}');
    expect(home).toContain('<CommunityPostCard');
  });

  it('badge sirf posts dekhne par reset, Moderation khulne par nahi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain(
      "activeTab !== 'BuddyConnect' || moderationTab !== 'posts'",
    );
    // Neeche wala Moderation tab badge nahi le jaata, reports kholta hai.
    expect(home).toContain("setModerationTab('reports'); setActiveTab('BuddyConnect')");
    expect(home).not.toContain('badge: communityBadge');
  });
});

import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Varun 26 Dec: Moderation page ke corner mein + icon nahi,
// teeno button (Reports/Location/Help) header se thoda neeche.
describe('admin moderation header', () => {
  const home = read('src/features/admin/screens/AdminHomeScreen.tsx');

  it('+ icon sirf Community Posts par hai, Moderation par nahi', () => {
    expect(home).toContain("right={moderationTab === 'posts' ? (");
    expect(home).toContain('accessibilityLabel="Create post"');
    expect(home).toContain(') : undefined}');
  });

  it('teeno button header se thoda neeche hain', () => {
    expect(home).toContain(
      "modTabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 14, marginBottom: 12 }",
    );
    expect(home).toContain("{ key: 'reports', label: 'Reports'");
    expect(home).toContain("{ key: 'location', label: 'Location'");
    expect(home).toContain("{ key: 'help', label: 'Help'");
  });
});

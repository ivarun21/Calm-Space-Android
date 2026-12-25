import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun (25 Dec 2026): Moderation tab se Experts tab ka button
// hata do aur uski file bhi.
describe('moderation experts tab removed 2026-12-25', () => {
  it('Moderation me sirf Reported Posts aur Phone Updates tabs hain', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain(
      "[['reports', 'Reported Posts'], ['phones', 'Phone Updates']]",
    );
    expect(home).not.toContain("['experts', 'Experts']");
    expect(home).not.toContain("moderationTab === 'experts'");
    expect(home).not.toContain('expertSignupCard');
  });
});

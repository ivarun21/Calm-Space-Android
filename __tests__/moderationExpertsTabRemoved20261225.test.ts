import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun (25 Dec 2026): Moderation se Experts tab gaya, phir
// Phone Updates tab bhi poora hata diya. Ab sirf Reported Posts.
describe('moderation tabs removed 2026-12-25', () => {
  it('Moderation me Experts aur Phone Updates dono nahi hain', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).not.toContain("['experts', 'Experts']");
    expect(home).not.toContain("moderationTab === 'experts'");
    expect(home).not.toContain('expertSignupCard');
    expect(home).not.toContain('Phone Updates');
    expect(home).toContain('<ContentReports />');
  });
});

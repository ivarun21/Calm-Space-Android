import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun (25 Dec 2026): Phone Updates tab poora hata diya.
// Moderation me ab sirf Reported Posts hai, Community Posts alag.
describe('admin community tabs 2026-12-25', () => {
  it('Moderation me sirf Reported Posts, Phone Updates gaya', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).toContain('<ContentReports />');
    expect(home).toContain('High Priority Reports');
    expect(home).not.toContain('Phone Updates');
    expect(home).not.toContain('PhoneUpdates');
    expect(home).not.toContain("'phones'");
    // Neeche wala Moderation tab reports kholta hai.
    expect(home).toContain("setModerationTab('reports'); setActiveTab('BuddyConnect')");
  });
});

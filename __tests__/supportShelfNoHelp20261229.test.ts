import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Support Shelf par Help button nahi,
// Settings mein Need Help pehle jaisa rahega.
describe('support shelf no help 2026-12-29', () => {
  it('shelf par Help button nahi', () => {
    const shelf = read('src/features/shared/screens/SupportScreen.tsx');
    expect(shelf).not.toContain('accessibilityLabel="Help"');
    expect(shelf).not.toContain("'/help'");
    expect(shelf).toContain('Support Shelf');
  });
  it('Settings Need Help rahega', () => {
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain('Need Help?');
  });
});

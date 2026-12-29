import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Support Shelf par Help/SOS button nahi,
// Settings mein Need Help aur SOS pehle jaise rahenge.
describe('support shelf no help 2026-12-29', () => {
  it('shelf par Help button nahi', () => {
    const shelf = read('src/features/shared/screens/SupportScreen.tsx');
    expect(shelf).not.toContain('accessibilityLabel="Help"');
    expect(shelf).not.toContain("'/help'");
    expect(shelf).toContain('Support Shelf');
  });
  it('shelf par SOS button nahi, Settings SOS rahega', () => {
    const shelf = read('src/features/shared/screens/SupportScreen.tsx');
    expect(shelf).not.toContain('accessibilityLabel="SOS"');
    expect(shelf).not.toContain("openAreaRoute('emergency')");
    expect(shelf).not.toContain('name="sos"');
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain('accessibilityLabel="SOS emergency"');
  });
  it('Settings Need Help rahega', () => {
    const settings = read('components/settings/AccountSettingsSection.tsx');
    expect(settings).toContain('Need Help?');
  });
  it('support page 2 row 2 column grid, Expert Location adjust', () => {
    const shelf = read('src/features/shared/screens/SupportScreen.tsx');
    expect(shelf).toContain('styles.supportGrid');
    expect(shelf).toContain("flexBasis: '48%'");
    expect(shelf).toContain("flexWrap: 'wrap'");
    expect(shelf).toContain("area === 'expert'");
    expect(shelf).toContain("'/expert/location'");
    expect(shelf).not.toContain('maxWidth: 220');
  });
});

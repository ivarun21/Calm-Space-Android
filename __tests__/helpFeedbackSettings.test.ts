import { readFileSync } from 'fs';
import { join } from 'path';

const section = readFileSync(join(__dirname, '..', 'components/settings/AccountSettingsSection.tsx'), 'utf8');

describe('Need Help in Settings', () => {
  it('shows the button in the shared settings section used by every panel', () => {
    expect(section).toContain('Need Help');
    expect(section).toContain("router.push('/help'");
  });
  it('reuses the existing help form instead of a duplicate', () => {
    const help = readFileSync(join(__dirname, '..', 'app/(public)/help.tsx'), 'utf8');
    expect(help).toContain('HelpScreen');
  });
});

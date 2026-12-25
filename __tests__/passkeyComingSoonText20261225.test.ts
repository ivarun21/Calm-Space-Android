import { readFileSync } from 'fs';
import { join } from 'path';

const source = readFileSync(
  join(__dirname, '..', 'components', 'settings', 'PasskeySettingsSection.tsx'),
  'utf8',
);

describe('Passkey settings text (Varun, 25 Dec 2026)', () => {
  it('does not show the coming soon / password text', () => {
    expect(source).not.toContain('Coming soon');
    expect(source).not.toContain('Sign in with your password as usual');
  });

  it('testing ke liye Passkey heading word bhi hataya, kaam rakha', () => {
    expect(source).not.toContain('\n        Passkey\n');
    expect(source).toContain('Add a passkey');
  });
});

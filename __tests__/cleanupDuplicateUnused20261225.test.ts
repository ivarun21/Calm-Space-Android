import { existsSync } from 'fs';
import { join } from 'path';

// 25 Dec 2026 (Varun): duplicate, copy aur unused testing
// files saaf. Kaam ki aur future wali (Email OTP, Passkey)
// files bani rehni chahiye.
const root = join(__dirname, '..');
const has = (file: string) => existsSync(join(root, file));

describe('duplicate unused files saaf (25 Dec 2026)', () => {
  it('dead aur duplicate files maujood nahi hain', () => {
    for (const file of [
      'src/features/admin/hooks/useAdminDashboard.ts',
      'api/ExpertMessages.ts',
      'src/components/AnimatedBackground.tsx',
      'components/AnimatedBackground.tsx',
      'src/components/ThemedText.tsx',
      'lib/useAppRefresh.ts',
      'lib/clipboardSafety.ts',
      '__tests__/clipboardSafety.test.ts',
      '.eas/workflows/update.yml',
      'docs/self-host-ota.md',
      '__tests__/doodleFirstTouch20261225.test.ts',
    ]) {
      expect(has(file)).toBe(false);
    }
  });

  it('future wali files bani hain', () => {
    for (const file of [
      'docs/passkey-setup.md',
      'docs/email-code-setup.md',
      'docs/ota-bridge-setup.md',
      '__tests__/passkey.test.ts',
      '__tests__/doodleDirectTouch20261225.test.ts',
    ]) {
      expect(has(file)).toBe(true);
    }
  });
});

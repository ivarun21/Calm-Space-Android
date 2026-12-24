import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function tsxFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) return tsxFiles(rel);
    return rel.endsWith('.tsx') ? [rel] : [];
  });
}

const allScreens = ['app', 'src', 'components'].flatMap(tsxFiles);

describe('spinner/refresh loading sab panel se hata (24 Dec 2026)', () => {
  it('pull-refresh spinner kahin nahi hai', () => {
    for (const file of allScreens) {
      const src = read(file);
      expect(src).not.toContain('RefreshControl');
      expect(src).not.toContain('refreshControl=');
      expect(src).not.toContain('useAppRefresh');
    }
  });

  it('data-loading spinner nahi, sirf ek loading circle + button busy', () => {
    const loadingLabels = [
      'Loading posts', 'Loading users', 'Loading announcements',
      'Loading reports', 'Loading activity logs', 'Loading comments',
      'Loading journal', 'Loading sessions', 'Loading media',
      'Loading available people', 'Loading available times',
      'Loading authenticator status', 'Loading details',
    ];
    for (const file of allScreens) {
      const src = read(file);
      for (const label of loadingLabels) {
        expect(src).not.toContain(`accessibilityLabel="${label}"`);
        expect(src).not.toContain(`accessibilityLabel={'${label}'}`);
      }
      expect(src).not.toContain('Refreshing...');
      expect(src).not.toContain('Loading posts...');
      expect(src).not.toContain('Loading comments...');
    }
    // Ek loading circle wala rule: app open/gate par yahi.
    expect(read('components/AppLoadingScreen.tsx'))
      .toContain('<ActivityIndicator size="large"');
    // AutoRetry peeche try karta hai, spinner nahi dikhata.
    const autoRetry = read('components/AutoRetry.tsx');
    expect(autoRetry).not.toContain('ActivityIndicator');
    expect(autoRetry).toContain('return null;');
    // Button busy alag hai, woh rehta hai.
    expect(read('src/features/auth/screens/LoginScreen.tsx'))
      .toContain('{isLoading && <ActivityIndicator');
  });

  it('screen cache se turant, background fresh', () => {
    const provider = read('src/providers/QueryProvider.tsx');
    expect(provider).toContain('staleTime: 60_000');
    expect(provider).toContain('refetchOnReconnect: true');
    expect(provider).not.toContain('pull');
  });
});

describe('PIN/OTP/authenticator auto submit (24 Dec 2026)', () => {
  it('PinBoxes number dalte hi agla box, 6 poore hote hi onComplete', () => {
    const boxes = read('components/PinBoxes.tsx');
    expect(boxes).toContain('value.length === i');
    expect(boxes).toContain(
      'if (clean.length === 6 && value.length < 6) onComplete?.(clean);',
    );
  });

  it('har PinBoxes jagah onComplete laga hai', () => {
    let total = 0;
    let withComplete = 0;
    for (const file of allScreens) {
      const src = read(file);
      const starts = [...src.matchAll(/<PinBoxes/g)];
      total += starts.length;
      for (const match of starts) {
        const block = src.slice(match.index, match.index + 600);
        if (block.includes('onComplete=')) withComplete += 1;
      }
    }
    expect(total).toBeGreaterThan(0);
    expect(withComplete).toBe(total);
  });

  it('submit handler entered code leta hai, purana state nahi', () => {
    expect(read('components/RecoveryPinGate.tsx'))
      .toContain('submitRestore(entered)');
    expect(read('components/RecoveryPinGate.tsx'))
      .toContain('submitForgotOtp(entered)');
    expect(read('components/RecoveryPinGate.tsx'))
      .toContain('confirmPinRef.current?.focus()');
    expect(read('src/features/auth/screens/ForgotPasswordScreen.tsx'))
      .toContain('submitOtp(entered)');
    expect(read('app/_layout.tsx')).toContain('submitMfaCode(entered)');
    const mfa = read('components/settings/MfaSettingsSection.tsx');
    expect(mfa).toContain('confirmEnroll(entered)');
    expect(mfa).toContain('confirmDisable(entered)');
  });
});

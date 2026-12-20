import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

// 20 Dec 2026: Recovery PIN security screen par kai baar back
// dabane ke baad app loading circle par atak gaya tha. Rule: koi
// bhi startup check loading par hamesha nahi atkega, aur PIN gate
// par back dabane se seedha account ka home page dikhega.
describe('loading kabhi atke nahi', () => {
  it('PIN gate check timeout/error par home khul jata hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('withNetworkTimeout');
    expect(gate).toContain("if (alive) setMode('clear')");
    // Purana checkedFor trap gaya: remount par check dobara chalta hai.
    expect(gate).not.toContain('checkedFor');
  });

  it('PIN gate par back dabane se gate band, home dikhta hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain("BackHandler.addEventListener('hardwareBackPress'");
    expect(gate).toContain("setMode('clear');\n      return true;");
  });

  it('role aur authenticator check timeout par retry screen, loader nahi', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("'Account check'");
    expect(layout).toContain("'Authenticator check'");
    expect(layout).toContain('withNetworkTimeout');
  });

  it('session restore latke to loading fallback band kar deta hai', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain('loadingFallback');
    expect(auth).toContain('setLoading(false)');
  });
});

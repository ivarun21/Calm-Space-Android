import { readFileSync } from 'fs';
import { join } from 'path';

const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');

// 20 Dec 2026: Recovery PIN security screen par kai baar back
// dabane ke baad app loading circle par atak gaya tha. Rule: koi
// bhi startup check loading par hamesha nahi atkega. 21 Dec 2026
// Varun: PIN gate back/network fail par bypass nahi hoga, retry
// screen aayegi, PIN set/restore kiye bina aage nahi.
describe('loading kabhi atke nahi', () => {
  it('PIN gate check fail par khud dobara try, Try Again screen nahi', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('withNetworkTimeout');
    expect(gate).not.toContain('Please Try Again');
    expect(gate).toContain('while (alive)');
    // Purana checkedFor trap gaya: remount par check dobara chalta hai.
    expect(gate).not.toContain('checkedFor');
  });

  it('PIN gate par back dabane se bypass nahi hota', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain("BackHandler.addEventListener('hardwareBackPress', () => true)");
  });

  it('role aur authenticator check timeout par retry screen, loader nahi', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("'Account check'");
    expect(layout).toContain("'Authenticator check'");
    expect(layout).toContain('withNetworkTimeout');
  });

  it('session restore dheere ho to fallback dobara maangta hai, login nahi bhejta', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain('loadingFallback');
    expect(auth).toContain('setLoading(false)');
  });
});

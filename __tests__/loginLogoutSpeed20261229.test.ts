import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('login/logout slow fix (29 Dec 2026)', () => {
  it('login lookup aur block check button se pehle peeche taiyaar', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('loginPrepareRef');
    expect(login).toContain('void prepareLogin(parsedInput)');
    expect(login).toContain('const prepared = await prepareLogin(parsedInput);');
    // Success toast blocked network check se pehle.
    const toastAt = login.indexOf("text1: 'Login successful'");
    const blockedAt = login.indexOf('void fetchAdminBlockedStatus(signedInUserId)');
    expect(toastAt).toBeGreaterThan(-1);
    expect(blockedAt).toBeGreaterThan(toastAt);
    // Galti record toast ko nahi rokta.
    expect(login).toContain('void recordLoginAttempt(email, false)');
    expect(login).not.toContain('await recordLoginAttempt(email, false)');
    // Double tap guard waisa hi.
    expect(login).toContain('if (loginRequestInFlight.current) return;');
    expect(login).toContain('disabled={isLoading}');
  });

  it('logout pehchan local session se, safai saath-saath', () => {
    const logout = read('lib/sessionLogout.ts');
    expect(logout).toContain('supabase.auth.getSession()');
    expect(logout).toContain("waitForPushRegistration(userId), 1_500");
    expect(logout).toContain('await Promise.all([');
    expect(logout).toContain('clearLocalAccountData(userId, [], true)');
    // Ek hi logout share hota hai, do baar dabane par dusra nahi.
    expect(logout).toContain('if (logoutInFlight) return logoutInFlight;');
    const push = read('lib/notificationService.ts');
    const revoke = push.slice(push.indexOf('revokeCurrentDevicePushToken'));
    expect(revoke).not.toContain('supabase.auth.getUser()');
  });
});

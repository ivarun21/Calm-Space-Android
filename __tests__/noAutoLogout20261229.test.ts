import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(__dirname, '..', dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(__dirname, '..', rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(rel);
  }
  return out;
}

// Varun, 29 Dec 2026: auto logout band. Session sirf Logout
// dabane par khatm ho; dusre phone par wahi account login ho to
// purana phone logout na ho, 2-3 phone saath chalein.
describe('Auto logout band, multi-device session', () => {
  it('logout sirf is phone ka hai, sab phone ka nahi', () => {
    const logout = read('lib/sessionLogout.ts');
    expect(logout).toContain("supabase.auth.signOut({ scope: 'local' })");
    expect(logout).toContain('beginIntentionalSignOut()');
  });

  it('kahin bhi bina scope wala (sab-device) signOut nahi hai', () => {
    const files = [...walk('app'), ...walk('src'), ...walk('lib'), ...walk('api'), ...walk('components')];
    for (const file of files) {
      expect(read(file)).not.toMatch(/auth\.signOut\(\s*\)/);
    }
  });

  it('khaali session par login nahi, backup se restore try hota hai', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain('lastSessionRef');
    expect(auth).toContain('restoreSession()');
    expect(auth).toContain('readSessionBackup()');
    expect(auth).toContain('saveSessionBackup(nextSession)');
    expect(auth).toContain('isIntentionalSignOut()');
    expect(auth).toContain('supabase.auth.setSession({');
  });

  it('blocked/deleted par hi zabardasti bahar, woh bhi nishan ke saath', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain('fetchAdminBlockedStatus(sessionUserId)');
    expect(auth).toContain('isAccountNotFoundError(userError)');
    expect(auth.match(/beginIntentionalSignOut\(\);/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('session backup surakshit khaane mein hai, plain storage mein nahi', () => {
    const backup = read('lib/sessionBackup.ts');
    expect(backup).toContain('createChunkedSecureStorage');
    expect(backup).toContain('SecureStore');
    expect(backup).not.toContain('AsyncStorage');
  });
});

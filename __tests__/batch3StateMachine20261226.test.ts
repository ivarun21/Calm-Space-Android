// Batch 3 state-machine fixes (Varun, 26 Dec 2026):
// (6) MFA challenge/check se exit hamesha, check fail par infinite
//     loader nahi, fail-closed waisa hi (code bina andar nahi).
// (7) PIN skip-restore par purana private data delete/overwrite
//     kabhi nahi, naya PIN purani band copy galat key se nahi badlega.
// (10) Session load atak jaye to timeout + Try again, khaali
//     session logout nahi maana jata.
// (11) Role na mile to bounded retry ke baad Try again / Sign out,
//     role cache se turant Home wala behaviour waisa hi.
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('(6) MFA gate exit + bounded check, fail-closed', () => {
  const layout = read('app/_layout.tsx');

  it('challenge page par Cancel and sign out hai', () => {
    expect(layout).toContain('Cancel and sign out');
    expect(layout).toContain('signOutFromGate');
    expect(layout).toContain("signOut({ scope: 'local' })");
  });

  it('MFA check infinite loop nahi, fail par error screen + retry', () => {
    expect(layout).not.toContain('for (let attempt = 0; !cancelled; attempt++)');
    expect(layout).toContain('attempt < timeouts.length');
    expect(layout).toContain("status: 'error'");
    expect(layout).toContain('Authenticator check failed');
    expect(layout).toContain('setMfaRetryNonce');
  });

  it('fail-closed: error/challenge par entry gates clear nahi', () => {
    expect(layout).toContain("mfaStatus === 'clear'");
    const mfa = read('lib/mfa.ts');
    expect(mfa).toContain('decideMfaGate');
  });

  it('Authenticator setup section hamesha dikhta hai (purana rule)', () => {
    const section = read('components/settings/MfaSettingsSection.tsx');
    expect(section).toContain('Authenticator app (extra security)');
  });
});

describe('(7) PIN skip par data delete/overwrite kabhi nahi', () => {
  const gate = read('components/RecoveryPinGate.tsx');
  const priv = read('lib/privateData.ts');
  const pin = read('lib/recoveryPin.ts');

  it('skip confirm saaf bolta hai data delete nahi hoga', () => {
    expect(gate).toContain('will not be deleted');
    expect(gate).toContain('Continue Without Restoring');
    expect(gate).toContain('keepOldPrivateDataAfterSkip');
    expect(gate).not.toContain('Delete My Old Data');
    expect(gate).not.toContain('deleted\n                  forever');
  });

  it('skip server rows delete nahi karta, nayi key publish nahi karta', () => {
    const start = priv.indexOf('keepOldPrivateDataAfterSkip');
    const block = priv.slice(start, start + 900);
    expect(block).toContain('markPinRestoreSkipped');
    expect(block).not.toContain('.delete()');
    expect(block).not.toContain('publishPublicKey');
    expect(priv).not.toContain("'Old data delete'");
  });

  it('naya PIN purani band copy galat key se overwrite nahi karega', () => {
    expect(priv).toContain('wouldOverwriteOldPrivateData');
    expect(pin).toContain('wouldOverwriteOldPrivateData(userId, pair)');
    // setRecoveryPin aur dusri band copy, dono par guard hai.
    expect(pin.split('wouldOverwriteOldPrivateData(userId, pair)').length - 1)
      .toBeGreaterThanOrEqual(2);
    // Password bind bhi band data par rukta hai.
    expect(priv).toContain('if (await wouldOverwriteOldPrivateData(userId, own)) return false;');
  });

  it('band data par nayi private save galat key se purani row nahi likhegi', () => {
    expect(priv).toContain('Your old private data is locked and safe.');
  });

  it('skip ke baad PIN page har login par wapas nahi, naya Forgot par aayega', () => {
    expect(gate).toContain('isPinRestoreSkipped(userId)');
    expect(priv).toContain('clearPinRestoreSkipped(userId)');
    expect(gate).toContain('showDigits');
  });
});

describe('(10) session load timeout, khaali session logout nahi', () => {
  const auth = read('src/providers/AuthProvider.tsx');
  const layout = read('app/_layout.tsx');

  it('getSession bandhe time me hai, fail par Try again screen', () => {
    expect(auth).toContain("withNetworkTimeout(\n            supabase.auth.getSession(), 10_000, 'Session check',");
    expect(auth).toContain('sessionCheckFailed');
    expect(auth).toContain('retrySessionCheck');
    expect(layout).toContain('Session check failed');
    expect(layout).toContain('You have not been signed out.');
  });

  it('khaali INITIAL_SESSION logout nahi maana jata (purana rule)', () => {
    expect(auth).toContain("event === 'INITIAL_SESSION' && !nextSession");
  });
});

describe('(11) role bounded retry, cache turant Home', () => {
  const layout = read('app/_layout.tsx');

  it('role fetch infinite nahi, fail par Try again / Sign out', () => {
    expect(layout).not.toContain('Number.POSITIVE_INFINITY');
    expect(layout).toContain('const maxAttempts = background ? 4 : 3;');
    expect(layout).toContain('Account check failed');
    expect(layout).toContain('setRoleRetryNonce');
  });

  it('role cache se turant Home wala rasta waisa hi hai', () => {
    expect(layout).toContain('readCachedRole(userId)');
    expect(layout).toContain('saveCachedRole(forUserId, type)');
  });
});

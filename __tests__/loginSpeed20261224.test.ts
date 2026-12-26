import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('login ke baad home 1 second ke andar (24 Dec 2026)', () => {
  it('aam logout login-speed cache rakhta hai, private data saaf hota hai', () => {
    const logout = read('lib/sessionLogout.ts');
    expect(logout).toContain('keepLoginSpeedCache = false');
    expect(logout).toContain('clearLocalAccountData(userId, [], true)');
    // Private key/chat/journal har logout par saaf hi rehte hain.
    expect(logout).toContain('clearPrivateDataKeys(userId)');
    expect(logout).toContain('clearChatCacheForUser(userId)');
  });

  it('PIN hai to home turant, key ka pakka check peeche', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    const clearAt = gate.indexOf("saveClearCache();\n          setMode('clear');");
    const waitAt = gate.indexOf('await waitForUnlock();', clearAt);
    expect(clearAt).toBeGreaterThan(-1);
    expect(waitAt).toBeGreaterThan(clearAt);
    // Band key nikle to restore page wapas aata hai.
    expect(gate).toContain("setMode('restore')");
    // Cache clear ke liye khuli key ka wait nahi.
    expect(gate).toContain("const fastClear = !recoveryNeeded && cachedClear === '1';");
  });

  it('PIN/profile check parallel prefetch, dikhne ka order wahi', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('active={mfaStatus === \'clear\'');
    expect(layout).toContain('pinClearUserId === userId');
    expect(read('components/RecoveryPinGate.tsx')).toContain('if (!active || mode === \'clear\') return null;');
    expect(read('components/ProfileDetailsGate.tsx')).toContain('if (!active || mode === \'clear\') return null;');
  });

  it('derive delay 650ms se 100ms', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('setTimeout(resolve, 100)');
    expect(login).not.toContain('setTimeout(resolve, 650)');
  });
});

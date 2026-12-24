import * as fs from 'fs';
import * as path from 'path';
import { tokenAssuranceLevel } from '@/lib/mfa';
import { createChunkedSecureStorage } from '@/lib/secureSessionStorage';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('startup/login speed (24 Dec 2026)', () => {
  it('session chunk saath-saath padhte hain, ek-ek karke nahi', async () => {
    const store = new Map<string, string>();
    let active = 0; let maxActive = 0;
    const slow = {
      async getItemAsync(key: string) {
        active += 1; maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 5));
        active -= 1;
        return store.get(key) ?? null;
      },
      async setItemAsync(key: string, value: string) { store.set(key, value); },
      async deleteItemAsync(key: string) { store.delete(key); },
    };
    const storage = createChunkedSecureStorage(slow);
    const value = 'x'.repeat(5000);
    await storage.setItem('session', value);
    maxActive = 0;
    await expect(storage.getItem('session')).resolves.toBe(value);
    expect(maxActive).toBeGreaterThan(1);
  });

  it('aal2 token bina network pehchana jata hai, galat token nahi', () => {
    const payload = Buffer.from(JSON.stringify({ aal: 'aal2' })).toString('base64url');
    expect(tokenAssuranceLevel(`h.${payload}.s`)).toBe('aal2');
    expect(tokenAssuranceLevel('not-a-token')).toBeNull();
    expect(tokenAssuranceLevel(null)).toBeNull();
  });

  it('PIN gate cache se khulta hai par pakka check peeche chalta hai', () => {
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('calm.pinGateClear.');
    expect(gate).toContain('fastClear');
    // Server check aur restore raasta waisa hi hai.
    expect(gate).toContain('hasRecoveryPin()');
    expect(gate).toContain("setMode('restore')");
    // Aam logout par login-speed cache rehta hai, delete/block par saaf.
    expect(read('lib/sessionLogout.ts')).toContain('keepLoginSpeedCache');
  });

  it('font/security splash ko 1 second nahi rokte', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('setFontTimedOut(true), 300');
    expect(layout).toContain("Promise.all([\n          import('jail-monkey'), import('expo-device'),");
    expect(layout).toContain("tokenAssuranceLevel(accessToken) === 'aal2'");
  });

  it('role cache memory me rehta hai, dobara storage nahi padhta', () => {
    const cache = read('lib/roleCache.ts');
    expect(cache).toContain('memoryRole');
    expect(cache).toContain('memoryRead');
  });
});

describe('animation 30% (24 Dec 2026)', () => {
  it('tab tap par page pehle, bubble baad me 48ms', () => {
    const bar = read('components/GlassTabBar.tsx');
    expect(bar).toContain('duration: 48');
    expect(bar.indexOf('item.onPress();\n    setSelectedKey')).toBeGreaterThan(-1);
    expect(bar).toContain('onPressIn=');
  });
});

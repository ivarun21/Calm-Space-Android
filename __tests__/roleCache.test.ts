// Slow network par "We could not verify your account type" wala
// error kabhi nahi aana chahiye (Varun, 22 Dec 2026): purana sahi
// role phone par cache rehta hai, usi se home khulta hai, fresh
// check peeche auto-retry ke saath chalta hai.
import * as fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readCachedRole, saveCachedRole, clearCachedRole } from '@/lib/roleCache';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('role cache', () => {
  const getItem = AsyncStorage.getItem as jest.Mock;
  const setItem = AsyncStorage.setItem as jest.Mock;
  const removeItem = AsyncStorage.removeItem as jest.Mock;

  beforeEach(async () => { jest.clearAllMocks(); await clearCachedRole(); jest.clearAllMocks(); });

  it('usi user ka cache lagta hai, dusre account ka kabhi nahi', async () => {
    getItem.mockResolvedValue(JSON.stringify({ userId: 'user-1', type: 'EXPERT' }));
    await expect(readCachedRole('user-1')).resolves.toBe('EXPERT');
    await expect(readCachedRole('user-2')).resolves.toBeNull();
  });

  it('galat/khaali cache par null, guess kabhi nahi', async () => {
    getItem.mockResolvedValue('not json');
    await expect(readCachedRole('user-1')).resolves.toBeNull();
    getItem.mockResolvedValue(JSON.stringify({ userId: 'user-1', type: 'SUPERUSER' }));
    await expect(readCachedRole('user-1')).resolves.toBeNull();
    getItem.mockResolvedValue(null);
    await expect(readCachedRole('user-1')).resolves.toBeNull();
  });

  it('role save hota hai, delete par cache saaf hota hai', async () => {
    await saveCachedRole('user-1', 'student');
    expect(setItem).toHaveBeenCalledWith(
      'calm_role_cache_v1',
      JSON.stringify({ userId: 'user-1', type: 'STUDENT' }),
    );
    await saveCachedRole('user-1', null);
    expect(removeItem).toHaveBeenCalledWith('calm_role_cache_v1');
    await clearCachedRole();
    expect(removeItem).toHaveBeenCalledTimes(2);
  });
});

describe('verify-account error kabhi nahi dikhta', () => {
  it('layout me role/MFA error screen nahi, auto-retry + cache hai', () => {
    const src = read('app/_layout.tsx');
    expect(src).not.toContain('We could not verify your account type');
    expect(src).not.toContain('We could not verify your authenticator status');
    expect(src).toContain('readCachedRole(userId)');
    expect(src).toContain('saveCachedRole(forUserId, type)');
    // Slow network ke liye sahi time aur dobara try
    expect(src).toContain('30000');
    expect(src).toContain('retrying');
  });

  it('login par profile fail screen nahi, cache se home ya auto-retry', () => {
    const src = read('src/features/auth/screens/LoginScreen.tsx');
    expect(src).not.toContain('We could not load your profile');
    expect(src).toContain('readCachedRole(sessionUserId)');
    expect(src).toContain('ACCOUNT_NOT_FOUND_MESSAGE');
  });

  it('logout par role cache saaf hota hai', () => {
    const src = read('lib/sessionLogout.ts');
    expect(src).toContain('ROLE_CACHE_KEY');
  });
});

describe('sign out ke raste (Varun, 22 + 26 Dec)', () => {
  it('PIN screen par escape nahi, MFA page par Cancel and sign out hai', () => {
    expect(read('components/RecoveryPinGate.tsx')).not.toContain('Back to login');
    expect(read('components/RecoveryPinGate.tsx')).toContain('Forgot PIN?');
    // 26 Dec: authenticator page se exit hamesha milega, lekin
    // code bina andar nahi (fail-closed waisa hi hai).
    expect(read('app/_layout.tsx')).toContain('Cancel and sign out');
  });

  it('Logout button teeno Settings me hai', () => {
    for (const rel of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      expect(read(rel)).toContain('Logout');
    }
  });
});

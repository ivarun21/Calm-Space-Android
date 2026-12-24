import {
  bindRestoredKeyToPassword,
  clearPrivateDataKeys,
  decryptForSelfUser,
  encryptForSelfUser,
  getKeyRecoveryNeeded,
  getOwnKeyPair,
  storeRestoredKeyPair,
  unlockPrivateData,
} from '@/lib/privateData';
import { bytesToBase64, LOCKED_TEXT } from '@/lib/privateDataCrypto';

jest.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 1) bytes[i] = (i * 37 + 11) % 256;
    return bytes;
  },
}));

const mockSecureStoreData = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecureStoreData.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    mockSecureStoreData.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockSecureStoreData.delete(key);
  },
}));

const mockPublicKeys = new Map<string, string>();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: (values: { public_key?: string }) => ({
        eq: async (_column: string, id: string) => {
          if (values.public_key) mockPublicKeys.set(id, values.public_key);
          return { error: null };
        },
      }),
      select: () => ({
        eq: (_column: string, id: string) => ({
          maybeSingle: async () => ({
            data: mockPublicKeys.has(id) ? { public_key: mockPublicKeys.get(id) } : null,
            error: null,
          }),
        }),
      }),
    }),
  },
}));

// Varun, 24 Dec 2026: Security PIN sirf register ke baad aur
// forgot password ke baad ek baar mange, har login par nahi.
// Forgot ke baad recovery naye password se update ho, usi
// password se login par data aaye.
describe('PIN once after forgot password', () => {
  it('PIN verify ke baad naye password se har login par data khulta hai', async () => {
    const userId = 'pin-once-user';
    const email = 'pin-once@example.com';
    // Register / purana password: key bani, data band hua.
    const oldPair = await unlockPrivateData(userId, email, 'old-password-1');
    const cipher = await encryptForSelfUser(userId, 'mera journal');
    await clearPrivateDataKeys(userId);

    // Forgot password: naye password se login, key mismatch,
    // recovery flag laga (gate PIN maangega, ek baar).
    await unlockPrivateData(userId, email, 'new-password-2');
    expect(await getKeyRecoveryNeeded(userId)).toBe(true);
    expect(await decryptForSelfUser(userId, cipher)).toBe(LOCKED_TEXT);

    // Sahi PIN: asal key wapas aayi aur naye password se band ho gayi.
    await storeRestoredKeyPair(userId, oldPair);
    expect(await bindRestoredKeyToPassword(userId)).toBe(true);
    expect(await decryptForSelfUser(userId, cipher)).toBe('mera journal');

    // Logout, phir naye password se login: PIN nahi, data seedha.
    await clearPrivateDataKeys(userId);
    const reopened = await unlockPrivateData(userId, email, 'new-password-2');
    expect(bytesToBase64(reopened.publicKey))
      .toBe(bytesToBase64(oldPair.publicKey));
    expect(await getKeyRecoveryNeeded(userId)).toBe(false);
    expect(await decryptForSelfUser(userId, cipher)).toBe('mera journal');

    // Ek aur logout/login par bhi waisa hi.
    await clearPrivateDataKeys(userId);
    await unlockPrivateData(userId, email, 'new-password-2');
    expect(await getKeyRecoveryNeeded(userId)).toBe(false);
    expect(await getOwnKeyPair(userId)).not.toBeNull();
    expect(await decryptForSelfUser(userId, cipher)).toBe('mera journal');
  }, 120000);

  it('password phir badle to band copy nahi khulti, PIN ek baar phir aayega', async () => {
    const userId = 'pin-once-user';
    const email = 'pin-once@example.com';
    await clearPrivateDataKeys(userId);
    await unlockPrivateData(userId, email, 'third-password-3');
    expect(await getKeyRecoveryNeeded(userId)).toBe(true);
  }, 120000);
});

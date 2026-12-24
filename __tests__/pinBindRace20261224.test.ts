import {
  bindRestoredKeyToPassword,
  bindRestoredKeyToPasswordWhenReady,
  clearPrivateDataKeys,
  decryptForSelfUser,
  encryptForSelfUser,
  getKeyRecoveryNeeded,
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

// Varun, 24 Dec 2026 (OTA ke baad bhi PIN har login par):
// PIN page recovery flag se turant aa jata hai, login wala
// unlock peeche chalta hai. PIN pehle daal diya to bind ko
// pending key milti hi nahi thi aur woh chup chaap fail ho
// jata tha. Ab bind unlock ka intezaar karta hai, aur session
// restore (password aaya hi nahi) par nishan lag jata hai jo
// agla unlock band copy mein badal deta hai.
describe('PIN bind race after forgot password', () => {
  it('PIN unlock khatm hone se pehle daala, phir bhi bind ho gaya', async () => {
    const userId = 'pin-race-user';
    const email = 'pin-race@example.com';
    const oldPair = await unlockPrivateData(userId, email, 'old-password-1');
    const cipher = await encryptForSelfUser(userId, 'mera journal');
    await clearPrivateDataKeys(userId);

    // Naye password se login: unlock peeche, PIN page pehle.
    const unlocking = unlockPrivateData(userId, email, 'new-password-2', {
      beforeDerive: () => new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      }),
    });
    // User ne turant sahi PIN daal diya.
    await storeRestoredKeyPair(userId, oldPair);
    const bound = bindRestoredKeyToPasswordWhenReady(userId);
    await unlocking;
    expect(await bound).toBe(true);
    expect(await decryptForSelfUser(userId, cipher)).toBe('mera journal');

    // Logout, naye password se login: PIN nahi, data seedha.
    await clearPrivateDataKeys(userId);
    const reopened = await unlockPrivateData(userId, email, 'new-password-2');
    expect(bytesToBase64(reopened.publicKey))
      .toBe(bytesToBase64(oldPair.publicKey));
    expect(await getKeyRecoveryNeeded(userId)).toBe(false);
    expect(await decryptForSelfUser(userId, cipher)).toBe('mera journal');
  }, 120000);

  it('session restore par PIN verify, agla login bind kar deta hai', async () => {
    const userId = 'pin-race-user-2';
    const email = 'pin-race-2@example.com';
    const oldPair = await unlockPrivateData(userId, email, 'old-password-1');
    const cipher = await encryptForSelfUser(userId, 'dusra journal');
    await clearPrivateDataKeys(userId);

    // Forgot ke baad login par PIN aaya lekin is session mein
    // unlock chala hi nahi (session restore): bind nishan laga
    // kar ruk jata hai, data PIN se khul jata hai.
    await unlockPrivateData(userId, email, 'new-password-2');
    expect(await getKeyRecoveryNeeded(userId)).toBe(true);
    expect(await decryptForSelfUser(userId, cipher)).toBe(LOCKED_TEXT);
    await clearPrivateDataKeys(userId);
    await storeRestoredKeyPair(userId, oldPair);
    expect(await bindRestoredKeyToPassword(userId)).toBe(false);

    // Agla password login: nishan dekh kar band copy ban gayi,
    // PIN nahi maanga, data khula.
    const reopened = await unlockPrivateData(userId, email, 'new-password-2');
    expect(bytesToBase64(reopened.publicKey))
      .toBe(bytesToBase64(oldPair.publicKey));
    expect(await getKeyRecoveryNeeded(userId)).toBe(false);
    expect(await decryptForSelfUser(userId, cipher)).toBe('dusra journal');

    // Logout ke baad bhi waisa hi: band copy se khulta hai.
    await clearPrivateDataKeys(userId);
    await unlockPrivateData(userId, email, 'new-password-2');
    expect(await getKeyRecoveryNeeded(userId)).toBe(false);
    expect(await decryptForSelfUser(userId, cipher)).toBe('dusra journal');
  }, 120000);
});

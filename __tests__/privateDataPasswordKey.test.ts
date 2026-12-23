import {
  clearPrivateDataKeys,
  decryptForSelfUser,
  decryptWithUser,
  deriveKeyPair,
  encryptForSelfUser,
  encryptForUser,
  unlockPrivateData,
} from '@/lib/privateData';
import { bytesToBase64, isEncrypted, LOCKED_TEXT } from '@/lib/privateDataCrypto';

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

describe('password-derived private key', () => {
  it('wahi email/password dusre phone par wahi keypair banata hai', () => {
    const first = deriveKeyPair('User@Example.com', 'secret-password');
    const secondPhone = deriveKeyPair('user@example.com', 'secret-password');
    expect(bytesToBase64(secondPhone.publicKey)).toBe(bytesToBase64(first.publicKey));
    expect(bytesToBase64(secondPhone.secretKey)).toBe(bytesToBase64(first.secretKey));
  }, 60000);

  it('galat password se alag key banti hai', () => {
    const first = deriveKeyPair('user@example.com', 'secret-password');
    const wrong = deriveKeyPair('user@example.com', 'other-password');
    expect(bytesToBase64(wrong.publicKey)).not.toBe(bytesToBase64(first.publicKey));
  }, 60000);

  it('message ciphertext database mein jata hai, receiver aur sender dono khol sakte hain', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    await unlockPrivateData('user-b', 'b@example.com', 'password-b');
    const cipher = await encryptForUser('user-a', 'user-b', 'hello private');
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('hello');
    expect(await decryptWithUser('user-b', 'user-a', cipher)).toBe('hello private');
    expect(await decryptWithUser('user-a', 'user-b', cipher)).toBe('hello private');
  }, 60000);

  it('journal apni password-key se band hota hai, plain purana dikhta hai', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    const cipher = await encryptForSelfUser('user-a', 'आज का journal');
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('journal');
    expect(await decryptForSelfUser('user-a', cipher)).toBe('आज का journal');
    expect(await decryptForSelfUser('user-a', 'purana plain')).toBe('purana plain');
  }, 60000);

  it('dusre ki public key na mile to bhi plain nahi, apni key se band jata hai', async () => {
    // Jaan-boojh kar design (20 Dec 2026): receiver ne updated app
    // na khola ho to message roka nahi jata, sender ki key se band
    // hokar jata hai; receiver ki key aane par sender ka app use
    // uski key se dobara band kar deta hai (migratePlainSentMessages).
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    const cipher = await encryptForUser('user-a', 'unknown-user', 'hi private');
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('hi private');
    // Sender khud khol sakta hai, jiske paas key nahi use band dikhta hai.
    expect(await decryptWithUser('user-a', 'unknown-user', cipher)).toBe('hi private');
    expect(await decryptWithUser('unknown-user', 'user-a', cipher)).toBe(LOCKED_TEXT);
  }, 60000);

  it('logout karke wahi password se login par asal chat khulti hai', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    await unlockPrivateData('user-b', 'b@example.com', 'password-b');
    const cipher = await encryptForUser('user-a', 'user-b', 'logout ke baad bhi asal');
    // Logout: phone se key hat gayi.
    await clearPrivateDataKeys('user-b');
    expect(await decryptWithUser('user-b', 'user-a', cipher)).toBe(LOCKED_TEXT);
    // Wahi password se login: key peeche banti hai, chat usi
    // beech khul jaye to decrypt intezaar karke asal text deta
    // hai, "Private" cache nahi hota.
    const unlocking = unlockPrivateData('user-b', 'b@example.com', 'password-b');
    expect(await decryptWithUser('user-b', 'user-a', cipher))
      .toBe('logout ke baad bhi asal');
    await unlocking;
  }, 60000);

  it('dusre ki purani cached public key ho to taaza key se khulta hai', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    await unlockPrivateData('user-b', 'b@example.com', 'password-b');
    const cipher = await encryptForUser('user-a', 'user-b', 'taaza key wala message');
    const realKey = mockPublicKeys.get('user-a');
    // Phone par galat/purani key cache ho gayi, server par sahi hai
    // aisa haal banao: pehle galat key server se aakar cache ho,
    // phir server sahi key de.
    const wrongPair = deriveKeyPair('a@example.com', 'galat-password');
    mockPublicKeys.set('user-a', bytesToBase64(wrongPair.publicKey));
    await clearPrivateDataKeys('user-b');
    await unlockPrivateData('user-b', 'b@example.com', 'password-b');
    expect(await decryptWithUser('user-b', 'user-a', cipher)).toBe(LOCKED_TEXT);
    mockPublicKeys.set('user-a', realKey as string);
    expect(await decryptWithUser('user-b', 'user-a', cipher))
      .toBe('taaza key wala message');
  }, 60000);
});

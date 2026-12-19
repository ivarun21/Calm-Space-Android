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

import {
  decryptForSelfUser,
  decryptWithUser,
  deriveKeyPair,
  encryptForSelfUser,
  encryptForUser,
  unlockPrivateData,
} from '@/lib/privateData';
import { bytesToBase64, isEncrypted } from '@/lib/privateDataCrypto';

describe('password-derived private key', () => {
  it('wahi email/password dusre phone par wahi keypair banata hai', () => {
    const first = deriveKeyPair('User@Example.com', 'secret-password');
    const secondPhone = deriveKeyPair('user@example.com', 'secret-password');
    expect(bytesToBase64(secondPhone.publicKey)).toBe(bytesToBase64(first.publicKey));
    expect(bytesToBase64(secondPhone.secretKey)).toBe(bytesToBase64(first.secretKey));
  });

  it('galat password se alag key banti hai', () => {
    const first = deriveKeyPair('user@example.com', 'secret-password');
    const wrong = deriveKeyPair('user@example.com', 'other-password');
    expect(bytesToBase64(wrong.publicKey)).not.toBe(bytesToBase64(first.publicKey));
  });

  it('message ciphertext database mein jata hai, receiver aur sender dono khol sakte hain', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    await unlockPrivateData('user-b', 'b@example.com', 'password-b');
    const cipher = await encryptForUser('user-a', 'user-b', 'hello private');
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('hello');
    expect(await decryptWithUser('user-b', 'user-a', cipher)).toBe('hello private');
    expect(await decryptWithUser('user-a', 'user-b', cipher)).toBe('hello private');
  });

  it('journal apni password-key se band hota hai, plain purana dikhta hai', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    const cipher = await encryptForSelfUser('user-a', 'आज का journal');
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('journal');
    expect(await decryptForSelfUser('user-a', cipher)).toBe('आज का journal');
    expect(await decryptForSelfUser('user-a', 'purana plain')).toBe('purana plain');
  });

  it('dusre ki public key na mile to plain bhejne ke bajaye error', async () => {
    await unlockPrivateData('user-a', 'a@example.com', 'password-a');
    await expect(encryptForUser('user-a', 'unknown-user', 'hi'))
      .rejects.toThrow(/not opened the updated app/);
  });
});

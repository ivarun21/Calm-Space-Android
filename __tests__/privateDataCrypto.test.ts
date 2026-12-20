import {
  base64ToBytes,
  bytesToBase64,
  decryptForSelf,
  decryptFrom,
  encryptFor,
  encryptForSelf,
  generateKeyPair,
  isEncrypted,
} from '@/lib/privateDataCrypto';
import { isWellFormedRoleChange } from '@/lib/integrity';

describe('private data encryption', () => {
  it('message sirf sahi receiver khol sakta hai', () => {
    const sender = generateKeyPair();
    const receiver = generateKeyPair();
    const stranger = generateKeyPair();
    const cipher = encryptFor('hello private', bytesToBase64(receiver.publicKey), sender.secretKey);
    expect(cipher).not.toBeNull();
    expect(isEncrypted(cipher)).toBe(true);
    expect(cipher).not.toContain('hello');
    expect(decryptFrom(cipher!, bytesToBase64(sender.publicKey), receiver.secretKey))
      .toBe('hello private');
    expect(decryptFrom(cipher!, bytesToBase64(sender.publicKey), stranger.secretKey))
      .toBeNull();
  });

  it('journal apni key se band aur khulta hai, Hindi text ke saath', () => {
    const pair = generateKeyPair();
    const cipher = encryptForSelf('आज मन ठीक है', pair);
    expect(cipher).not.toContain('आज');
    expect(decryptForSelf(cipher!, pair)).toBe('आज मन ठीक है');
  });

  it('csenc1. se shuru user text ciphertext nahi maana jata', () => {
    const pair = generateKeyPair();
    expect(isEncrypted('csenc1.hello')).toBe(false);
    expect(isEncrypted('csenc1.my journal entry today')).toBe(false);
    expect(decryptForSelf('csenc1.hello', pair)).toBe('csenc1.hello');
    const cipher = encryptForSelf('csenc1.hello', pair);
    expect(isEncrypted(cipher)).toBe(true);
    expect(decryptForSelf(cipher!, pair)).toBe('csenc1.hello');
  });

  it('purana plain text waisa hi laut-ta hai', () => {
    const pair = generateKeyPair();
    expect(decryptForSelf('purana journal', pair)).toBe('purana journal');
  });

  it('galat public key par encrypt nahi hota', () => {
    const sender = generateKeyPair();
    expect(encryptFor('x', 'not-a-key!!', sender.secretKey)).toBeNull();
    expect(base64ToBytes('!!')).toBeNull();
  });
});

describe('role lock', () => {
  it('student apna role nahi badal sakta', () => {
    expect(isWellFormedRoleChange({
      actorId: 'a', actorRole: 'STUDENT', targetId: 'a',
      currentRole: 'STUDENT', newRole: 'EXPERT',
    }).ok).toBe(false);
  });

  it('peer/expert dusre ka role nahi badal sakte', () => {
    for (const role of ['PEER', 'EXPERT', 'STUDENT']) {
      expect(isWellFormedRoleChange({
        actorId: 'a', actorRole: role, targetId: 'b',
        currentRole: 'STUDENT', newRole: 'PEER',
      }).ok).toBe(false);
    }
  });

  it('admin dusre ka role badal sakta hai, apna nahi', () => {
    expect(isWellFormedRoleChange({
      actorId: 'admin', actorRole: 'ADMIN', targetId: 'b',
      currentRole: 'STUDENT', newRole: 'EXPERT',
    }).ok).toBe(true);
    expect(isWellFormedRoleChange({
      actorId: 'admin', actorRole: 'ADMIN', targetId: 'admin',
      currentRole: 'ADMIN', newRole: 'STUDENT',
    }).ok).toBe(false);
  });
});

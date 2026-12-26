declare module 'tweetnacl' {
  interface BoxKeyPair {
    publicKey: Uint8Array;
    secretKey: Uint8Array;
  }
  interface Nacl {
    box: {
      (message: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array;
      open(cipher: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, secretKey: Uint8Array): Uint8Array | null;
      keyPair(): BoxKeyPair;
      publicKeyLength: number;
      secretKeyLength: number;
      nonceLength: number;
    };
    randomBytes(length: number): Uint8Array;
    setPRNG(fn: (x: Uint8Array, n: number) => void): void;
  }
  const nacl: Nacl;
  export default nacl;
}

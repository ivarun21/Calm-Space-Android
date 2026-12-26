// Registration/login must never hang: every auth network step is
// time-bounded, and PBKDF2 derivation yields so the UI stays alive.
import * as fs from 'fs';
import * as path from 'path';

import {
  AUTH_TIMEOUTS,
  NetworkTimeoutError,
  isNetworkTimeoutError,
  withNetworkTimeout,
} from '@/lib/networkTimeout';
import { deriveKeyPair, deriveKeyPairAsync } from '@/lib/privateData';
import { bytesToBase64 } from '@/lib/privateDataCrypto';

jest.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => new Uint8Array(length),
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => undefined,
  deleteItemAsync: async () => undefined,
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: async () => ({ error: null }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    }),
  },
}));

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

describe('withNetworkTimeout', () => {
  it('resolves with the value when the call finishes in time', async () => {
    await expect(withNetworkTimeout(Promise.resolve(42), 1000, 'Test step')).resolves.toBe(42);
  });

  it('rejects with a named timeout instead of hanging forever', async () => {
    const never = new Promise(() => undefined);
    await expect(withNetworkTimeout(never, 20, 'Account creation')).rejects.toBeInstanceOf(
      NetworkTimeoutError,
    );
    await expect(withNetworkTimeout(never, 20, 'Account creation')).rejects.toMatchObject({
      name: 'NetworkTimeoutError',
      step: 'Account creation',
    });
  });

  it('a late rejection after the timeout is handled, not unhandled', async () => {
    let rejectLate: (err: Error) => void = () => undefined;
    const slow = new Promise((_resolve, reject) => {
      rejectLate = reject;
    });
    await expect(withNetworkTimeout(slow, 20, 'Sign in')).rejects.toBeInstanceOf(
      NetworkTimeoutError,
    );
    rejectLate(new Error('late network failure'));
    // Give the rejection a tick to surface if it were unhandled.
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

  it('isNetworkTimeoutError recognises timeout errors only', () => {
    expect(isNetworkTimeoutError(new NetworkTimeoutError('Sign in', 1000))).toBe(true);
    expect(isNetworkTimeoutError(new Error('boom'))).toBe(false);
    expect(isNetworkTimeoutError(null)).toBe(false);
    expect(isNetworkTimeoutError('timeout')).toBe(false);
  });

  it('every auth budget is finite and positive', () => {
    for (const ms of Object.values(AUTH_TIMEOUTS)) {
      expect(Number.isFinite(ms)).toBe(true);
      expect(ms).toBeGreaterThan(0);
    }
  });
});

describe('chunked PBKDF2 derivation', () => {
  it('async derivation produces the identical keypair (old keys keep working)', async () => {
    const sync = deriveKeyPair('user@example.com', 'secret-password');
    const asyncPair = await deriveKeyPairAsync('User@Example.com', 'secret-password');
    expect(bytesToBase64(asyncPair.publicKey)).toBe(bytesToBase64(sync.publicKey));
    expect(bytesToBase64(asyncPair.secretKey)).toBe(bytesToBase64(sync.secretKey));
  }, 60000);

  it('iterations are unchanged and the loop yields', () => {
    const source = read('lib/privateData.ts');
    expect(source).toContain('const KDF_ITERATIONS = 30000;');
    expect(source).toContain('deriveKeyPairAsync');
    expect(source).toContain('await new Promise');
  });
});

describe('registration/login network steps are bounded', () => {
  it('signup wraps uniqueness, signUp, profile upsert and key setup', () => {
    const screen = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(screen).toContain('withNetworkTimeout(\n        supabase.auth.signUp(');
    expect(screen).toContain("supabase.from('profiles').upsert(");
    expect(screen).toContain('AUTH_TIMEOUTS.profileMs');
    expect(screen).toContain('AUTH_TIMEOUTS.unlockMs');
    expect(screen).toContain('This is taking too long');
    expect(screen).toContain('Go to Login');
    // Loading always clears, including after a timeout.
    expect(screen).toContain('registrationRequestInFlight.current = false;');
  });

  it('login wraps sign-in, reset email, passkey and key setup', () => {
    const screen = read('src/features/auth/screens/LoginScreen.tsx');
    expect(screen).toContain('supabase.auth.signInWithPassword({ email, password })');
    expect(screen).toContain('AUTH_TIMEOUTS.authMs');
    expect(screen).toContain('AUTH_TIMEOUTS.unlockMs');
    expect(screen).toContain('This is taking too long');
  });

  it('leaf helpers bound their own calls and fail open where designed', () => {
    expect(read('api/Profile.ts')).toContain("'Registration number check'");
    expect(read('lib/loginEmail.ts')).toContain("'Registration number lookup'");
    expect(read('lib/loginGuard.ts')).toContain('AUTH_TIMEOUTS.guardMs');
    expect(read('lib/adminUpdates.ts')).toContain("'Account status check'");
    expect(read('lib/privateData.ts')).toContain('AUTH_TIMEOUTS.publishMs');
  });

  it('ensureProfile is bounded and profile bina registration number ke bhi banti hai', () => {
    const source = read('lib/ensureProfile.ts');
    expect(source).toContain('withNetworkTimeout');
    expect(source).toContain('registration_number: seed.registration_number ?? null');
    expect(source).not.toContain('if (seed.registration_number === undefined) return null;');
  });
});

describe('startup performance gates', () => {
  it('splash font gate loads only Tinos, the only fontFamily used', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("Tinos: require('../assets/fonts/Tinos-Regular.ttf')");
    expect(layout).not.toContain('Agbalumo-Regular.ttf');
    expect(layout).not.toContain('IrishGrover-Regular.ttf');
    expect(layout).not.toContain('Roboto.ttf');
  });

  it('splash logo is one PNG, not 140 SVG paths', () => {
    const logo = read('components/SplashLogo.tsx');
    expect(logo).toContain('splash-logo.png');
    expect(logo).not.toContain('react-native-svg');
    expect(fs.existsSync(path.join(root, 'assets/images/splash-logo.png'))).toBe(true);
  });
});

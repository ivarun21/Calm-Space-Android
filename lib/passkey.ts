// Passkey sign-in (WebAuthn), Android Credential Manager ke saath.
//
// Code side taiyaar hai:
//   1. @supabase/supabase-js 2.120.1 (exact pin, beta API) client
//      mein experimental passkey opt-in ke saath.
//   2. react-native-passkey native module, guarded require se, taaki
//      purani build / Expo Go mein module na ho to app crash na kare.
//   3. Supabase two-step API: start -> native ceremony -> verify.
//
// Live hone ke liye ab bhi ye bahari cheezein chahiye, code se nahi
// banti (docs/passkey-setup.md):
//   - Ek relying-party domain jiska control hamare paas ho, Supabase
//     Authentication -> Passkeys mein wahi RP ID, Android origin
//     android:apk-key-hash:<signing certificate hash>.
//   - Us domain par /.well-known/assetlinks.json (package
//     com.calmspace.helpdeskapp + release SHA-256 fingerprint).
//   - .env mein EXPO_PUBLIC_PASSKEY_RP_ID wahi bare domain.
//   - Fresh prebuild (never --clean) aur nayi signed build; Android
//     9+ (API 28) par hi passkey chalega, purane phone par password.
//
// Jab tak RP ID set nahi, isPasskeyAvailable() false rehta hai, login
// par button nahi dikhta aur Settings section bhi hidden rehta hai
// (kuch render nahi hota). Password/authenticator login par koi
// asar nahi. Ye future feature hai, delete nahi karna.

import { supabase } from './supabase';
import {
  getOwnKeyPair, markKeyRecoveryNeeded, ownKeyMatchesPublished,
} from './privateData';

export type PasskeyReadiness = {
  available: boolean;
  missing: readonly string[];
};

type PasskeyApi = {
  startRegistration?: unknown;
  verifyRegistration?: unknown;
  startAuthentication?: unknown;
  verifyAuthentication?: unknown;
  list?: unknown;
  delete?: unknown;
};

type PasskeyAuthApi = { passkey?: PasskeyApi };

type NativePasskey = {
  isSupported: () => boolean;
  create: (request: unknown) => Promise<Record<string, unknown>>;
  get: (request: unknown) => Promise<Record<string, unknown>>;
};

export function passkeyReadiness(input: {
  authApi: PasskeyAuthApi | null | undefined;
  nativeWebAuthn: boolean;
  relyingPartyId: string | null | undefined;
}): PasskeyReadiness {
  const missing: string[] = [];
  const api = input.authApi?.passkey;
  if (
    typeof api?.startRegistration !== 'function' ||
    typeof api?.verifyRegistration !== 'function' ||
    typeof api?.startAuthentication !== 'function' ||
    typeof api?.verifyAuthentication !== 'function'
  ) {
    missing.push('supabase-js-passkey-api');
  }
  if (!input.nativeWebAuthn) missing.push('native-webauthn-module');
  const rpId = (input.relyingPartyId ?? '').trim();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(rpId)) {
    missing.push('relying-party-domain');
  }
  return { available: missing.length === 0, missing };
}

let nativeCache: NativePasskey | null | undefined;
let nativeLoad: Promise<NativePasskey | null> | null = null;

// Guarded lazy load: purani build mein native module nahi hota,
// to load fail hone par null milta hai, app crash nahi karta.
function loadNativePasskey(): Promise<NativePasskey | null> {
  nativeLoad ??= import('react-native-passkey')
    .then((mod) => {
      const passkey = (mod as unknown as { Passkey?: NativePasskey }).Passkey;
      nativeCache =
        passkey && typeof passkey.isSupported === 'function' &&
        passkey.isSupported()
          ? passkey
          : null;
      return nativeCache;
    })
    .catch(() => {
      nativeCache = null;
      return null;
    });
  return nativeLoad;
}

function nativePasskey(): NativePasskey | null {
  if (nativeCache === undefined) void loadNativePasskey();
  return nativeCache ?? null;
}

export function getPasskeyReadiness(): PasskeyReadiness {
  return passkeyReadiness({
    authApi: supabase.auth as PasskeyAuthApi,
    nativeWebAuthn: nativePasskey() !== null,
    relyingPartyId: process.env.EXPO_PUBLIC_PASSKEY_RP_ID,
  });
}

export function isPasskeyAvailable(): boolean {
  return getPasskeyReadiness().available;
}

const NOT_READY =
  'Passkey sign-in is not available in the app yet. Please sign in with your password.';

type StartResult = {
  data: { challenge_id: string; options: Record<string, unknown> } | null;
  error: unknown;
};

function passkeyApi() {
  return (supabase.auth as unknown as {
    passkey: {
      startRegistration: () => Promise<StartResult>;
      verifyRegistration: (input: {
        challengeId: string; credential: Record<string, unknown>;
      }) => Promise<{ error: unknown }>;
      startAuthentication: () => Promise<StartResult>;
      verifyAuthentication: (input: {
        challengeId: string; credential: Record<string, unknown>;
      }) => Promise<{
        data: { user?: { id: string } | null } | null; error: unknown;
      }>;
      list: () => Promise<{
        data: {
          id: string; friendly_name?: string; created_at?: string;
        }[] | null;
        error: unknown;
      }>;
      delete: (input: { passkeyId: string }) => Promise<{ error: unknown }>;
    };
  }).passkey;
}

function credentialJson(
  result: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...result,
    type: 'public-key',
    rawId: result.rawId ?? result.id,
  };
}

/** Signed-in user ke liye passkey banao (Settings se). */
export async function registerPasskey(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const native = await loadNativePasskey();
  if (!native || !isPasskeyAvailable()) return { ok: false, error: NOT_READY };
  try {
    const started = await passkeyApi().startRegistration();
    if (started.error || !started.data) {
      return { ok: false, error: 'Passkey could not be created. Please try again.' };
    }
    const credential = credentialJson(await native.create(started.data.options));
    const { error } = await passkeyApi().verifyRegistration({
      challengeId: started.data.challenge_id,
      credential,
    });
    if (error) {
      return { ok: false, error: 'Passkey could not be created. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Passkey could not be created. Please try again.' };
  }
}

/** Passkey se sign in. Email/registration nahi maangta. */
export async function signInWithPasskey(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  const native = await loadNativePasskey();
  if (!native || !isPasskeyAvailable()) return { ok: false, error: NOT_READY };
  try {
    const started = await passkeyApi().startAuthentication();
    if (started.error || !started.data) {
      return { ok: false, error: 'Passkey sign-in did not work. Please use your password.' };
    }
    const credential = credentialJson(await native.get(started.data.options));
    const { data, error } = await passkeyApi().verifyAuthentication({
      challengeId: started.data.challenge_id,
      credential,
    });
    if (error) {
      return { ok: false, error: 'Passkey sign-in did not work. Please use your password.' };
    }
    // Naye phone par private-data key nahi hoti (woh password se
    // banti hai). Key band ho to recovery PIN gate purana data
    // kholega; bina iske journal/messages chup-chaap locked rehte.
    const userId = data?.user?.id;
    if (userId) {
      const open = (await getOwnKeyPair(userId)) !== null &&
        (await ownKeyMatchesPublished(userId).catch(() => false));
      if (!open) await markKeyRecoveryNeeded(userId);
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Passkey sign-in did not work. Please use your password.' };
  }
}

export type PasskeyListItem = {
  id: string;
  friendlyName: string;
  createdAt: string;
};

export async function listPasskeys(): Promise<PasskeyListItem[]> {
  await loadNativePasskey();
  if (!isPasskeyAvailable()) return [];
  try {
    const { data, error } = await passkeyApi().list();
    if (error || !data) return [];
    return data.map((item) => ({
      id: item.id,
      friendlyName: item.friendly_name || 'Passkey',
      createdAt: item.created_at || '',
    }));
  } catch {
    return [];
  }
}

export async function deletePasskey(
  passkeyId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await loadNativePasskey();
  if (!isPasskeyAvailable()) return { ok: false, error: NOT_READY };
  try {
    const { error } = await passkeyApi().delete({ passkeyId });
    if (error) {
      return { ok: false, error: 'Passkey could not be removed. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Passkey could not be removed. Please try again.' };
  }
}

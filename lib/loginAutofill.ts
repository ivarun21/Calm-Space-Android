import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// Login autofill (Varun, 29 Dec 2026): aakhri safal login ka
// email ya registration number phone ke surakshit khaane
// (SecureStore) mein yaad rakho, taaki agli baar login screen
// khulte hi woh pehle se bhara mile. Password kabhi save nahi
// hota — woh phone ka apna autofill (Google Password Manager /
// iCloud Keychain) username+password hint se bharta hai.
// User box mein kuch aur likh de to wahi chalega; safal login
// par naya wala purane ki jagah le lega.

const IDENTIFIER_KEY = 'calm.login.identifier.v1';

async function readRaw(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(IDENTIFIER_KEY)
      : null;
  }
  return SecureStore.getItemAsync(IDENTIFIER_KEY);
}

async function deleteRaw(): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(IDENTIFIER_KEY);
    }
    return;
  }
  await SecureStore.deleteItemAsync(IDENTIFIER_KEY);
}

async function writeRaw(value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(IDENTIFIER_KEY, value);
    }
    return;
  }
  await SecureStore.setItemAsync(IDENTIFIER_KEY, value);
}

export async function readSavedLoginIdentifier(): Promise<string> {
  try {
    const saved = (await readRaw())?.trim() ?? '';
    // Sirf email ya registration number hi wapas bharo; kuch
    // aur pada ho to khaali box hi sahi hai.
    if (saved.includes('@') || /^\d+$/.test(saved)) return saved;
    return '';
  } catch {
    return '';
  }
}

export async function saveLoginIdentifier(identifier: string): Promise<void> {
  const value = identifier.trim();
  if (!value.includes('@') && !/^\d+$/.test(value)) return;
  try {
    await writeRaw(value);
  } catch {
    // Yaad na rahe to bhi login par koi asar nahi.
  }
}

export async function clearSavedLoginIdentifier(): Promise<void> {
  try {
    await deleteRaw();
  } catch {
    // Clear na ho to bhi login par koi asar nahi.
  }
}

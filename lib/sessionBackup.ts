import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { Session } from '@supabase/supabase-js';
import { createChunkedSecureStorage } from '@/lib/secureSessionStorage';

// Auto-logout band (Varun, 29 Dec 2026): session sirf Logout
// dabane par khatm hoga. Token refresh fail ho, net band ho ya
// dusre phone par wahi account login ho jaye, is phone ka
// session nahi girna chahiye. Isliye aakhri sahi session ki ek
// copy phone ke surakshit khaane (SecureStore) mein rakhi hai:
// Supabase apni copy refresh-fail par mita de to yahin se
// session wapas lagakar refresh dobara try hota hai.
//
// Jaan-boojh kar sign-out (Logout button, blocked/deleted
// account, recovery session band karna) pehle
// beginIntentionalSignOut() bulata hai: copy mit jaati hai aur
// AuthProvider khaali session ko asal logout maanta hai.

const BACKUP_KEY = 'calm.session.backup.v1';

const memoryStore = new Map<string, string>();
const webStore = {
  async getItemAsync(key: string) {
    return typeof window !== 'undefined'
      ? window.localStorage.getItem(key)
      : (memoryStore.get(key) ?? null);
  },
  async setItemAsync(key: string, value: string) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
    else memoryStore.set(key, value);
  },
  async deleteItemAsync(key: string) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
    else memoryStore.delete(key);
  },
};
const storage = createChunkedSecureStorage(
  Platform.OS === 'web' ? webStore : SecureStore,
);

let intentionalSignOutAt = 0;

export function beginIntentionalSignOut(): void {
  intentionalSignOutAt = Date.now();
  void clearSessionBackup().catch(() => undefined);
}

export function isIntentionalSignOut(): boolean {
  // Sign-out ka khaali-session event thodi der baad bhi aa
  // sakta hai; 60 second ki khidki use asal logout maanti hai.
  return Date.now() - intentionalSignOutAt < 60_000;
}

export async function saveSessionBackup(session: Session): Promise<void> {
  if (!session?.access_token || !session?.refresh_token || !session?.user?.id) return;
  await storage.setItem(BACKUP_KEY, JSON.stringify(session));
}

export async function readSessionBackup(): Promise<Session | null> {
  try {
    const raw = await storage.getItem(BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed?.access_token || !parsed?.refresh_token || !parsed?.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearSessionBackup(): Promise<void> {
  await storage.removeItem(BACKUP_KEY);
}

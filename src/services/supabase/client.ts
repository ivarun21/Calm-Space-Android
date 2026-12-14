import 'react-native-url-polyfill/auto';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';
import { resolveSupabaseConfig } from './config';

// These fallback values are Supabase's client-safe project URL and anon key.
// Both are public in compiled Expo builds. Database protection must use RLS policies.
// Deployment-specific EXPO_PUBLIC_ settings take precedence when provided.
const FALLBACK_SUPABASE_URL = 'https://jkkpeutduevzuelhlxnk.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impra3BldXRkdWV2enVlbGhseG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTY3NjA5NTIsImV4cCI6MjA3MjMzNjk1Mn0.9sZACfdTC7dT8km8sSKFzPDFhD7M2RIYO3ueua7GfHU';

const config = resolveSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  FALLBACK_SUPABASE_URL,
  FALLBACK_SUPABASE_ANON_KEY,
);

/** Validated public project URL. Use this instead of the client's
 * protected internal URL property when checking storage origins. */
export const SUPABASE_URL = config.url;
const SUPABASE_ANON_KEY = config.anonKey;

const ExpoSecureStoreAdapter = {
  getItem: (key: string) => {
    return SecureStore.getItemAsync(key);
  },
  // Supabase must be able to await writes and removals before continuing auth flows.
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoSecureStoreAdapter as any,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: {
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
  },
  db: {
    schema: 'public',
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

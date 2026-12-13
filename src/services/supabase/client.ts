import 'react-native-url-polyfill/auto';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

// These fallback values are Supabase's client-safe project URL and anon key.
// Both are public in compiled Expo builds. Database protection must use RLS policies.
// Deployment-specific EXPO_PUBLIC_ settings take precedence when provided.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || 'https://jkkpeutduevzuelhlxnk.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impra3BldXRkdWV2enVlbGhseG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTY3NjA5NTIsImV4cCI6MjA3MjMzNjk1Mn0.9sZACfdTC7dT8km8sSKFzPDFhD7M2RIYO3ueua7GfHU';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    'Supabase configuration missing. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in your local .env file, then restart Expo.'
  );
}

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

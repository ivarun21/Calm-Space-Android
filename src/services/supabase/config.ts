/** Pure Supabase client configuration validation.
 *
 * The mobile app must only ever use the public anon/publishable key over
 * HTTPS. A service_role key bypasses Row Level Security, so refuse to start
 * if one is configured by mistake. Database protection still depends on
 * live RLS policies; this guard only prevents a catastrophic misconfig. */

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

function jwtRole(key: string): string | null {
  const parts = key.split('.');
  if (parts.length !== 3) return null; // e.g. sb_publishable_ keys
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const decoded =
      typeof globalThis.atob === 'function'
        ? globalThis.atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const claims = JSON.parse(decoded) as { role?: unknown };
    return typeof claims.role === 'string' ? claims.role : null;
  } catch {
    return null;
  }
}

export function resolveSupabaseConfig(
  envUrl: string | undefined,
  envKey: string | undefined,
  fallbackUrl: string,
  fallbackKey: string,
): SupabaseConfig {
  const url = envUrl?.trim() || fallbackUrl;
  const anonKey = envKey?.trim() || fallbackKey;

  if (!url || !anonKey) {
    throw new Error(
      'Supabase configuration missing. Set EXPO_PUBLIC_SUPABASE_URL and ' +
        'EXPO_PUBLIC_SUPABASE_ANON_KEY in your local .env file, then restart Expo.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Supabase configuration invalid: EXPO_PUBLIC_SUPABASE_URL is not a valid URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Supabase configuration invalid: the Supabase URL must use HTTPS.');
  }

  if (jwtRole(anonKey) === 'service_role') {
    throw new Error(
      'Supabase configuration invalid: a service_role key must never be used in the mobile app. ' +
        'Use the public anon key and protect data with RLS.',
    );
  }

  return { url: parsed.origin, anonKey };
}

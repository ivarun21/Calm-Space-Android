import { useEffect, useState } from 'react';
import { supabase, SUPABASE_URL } from './supabase';

// Database hardening ke baad media/library bucket private honge:
// public URL kaam nahi karega. Stored URL sirf file ki pehchan hai,
// dikhane ke liye har baar login ke saath signed URL banta hai.
export const SIGNED_URL_SECONDS = 60 * 60;

export function parseStorageUrl(
  url: string | null | undefined,
): { bucket: string; path: string } | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const project = new URL(SUPABASE_URL);
    if (parsed.origin !== project.origin) return null;
    const match = parsed.pathname.match(
      /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/,
    );
    if (!match) return null;
    return { bucket: decodeURIComponent(match[1]), path: decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

const cache = new Map<string, { url: string; expiresAt: number }>();

export async function resolveSignedStorageUrl(
  urlOrPath: string | null | undefined,
  fallbackBucket?: string,
): Promise<string | null> {
  if (!urlOrPath) return null;
  const parsed = parseStorageUrl(urlOrPath);
  const bucket = parsed?.bucket ?? fallbackBucket;
  const path = parsed?.path ?? (urlOrPath.startsWith('http') ? null : urlOrPath);
  if (!bucket || !path) return urlOrPath;
  const key = bucket + '/' + path;
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.url;
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) return urlOrPath;
  cache.set(key, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
  return data.signedUrl;
}

export function useSignedStorageUrl(
  url: string | null | undefined,
  fallbackBucket = 'media',
): string | null {
  const [resolved, setResolved] = useState<string | null>(url ?? null);
  useEffect(() => {
    let alive = true;
    setResolved(url ?? null);
    if (url && parseStorageUrl(url)) {
      void resolveSignedStorageUrl(url, fallbackBucket).then((signed) => {
        if (alive && signed) setResolved(signed);
      });
    }
    return () => { alive = false; };
  }, [url, fallbackBucket]);
  return resolved;
}

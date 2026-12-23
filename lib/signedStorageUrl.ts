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
const inFlight = new Map<string, Promise<string | null>>();

/**
 * Signed URL banao. width diya ho to server se utni chaudi chhoti
 * preview maango: community photo asal mein 10 MB tak ki hoti hai,
 * feed mein poori download karne se photo der se dikhti thi.
 * Transform na chale to caller original par fallback karta hai.
 */
export async function resolveSignedStorageUrl(
  urlOrPath: string | null | undefined,
  fallbackBucket?: string,
  width?: number,
): Promise<string | null> {
  if (!urlOrPath) return null;
  const parsed = parseStorageUrl(urlOrPath);
  const bucket = parsed?.bucket ?? fallbackBucket;
  const path = parsed?.path ?? (urlOrPath.startsWith('http') ? null : urlOrPath);
  if (!bucket || !path) return urlOrPath;
  const key = bucket + '/' + path + (width ? '@' + width : '');
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.url;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = (async () => {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, SIGNED_URL_SECONDS, width
        ? { transform: { width, quality: 75, resize: 'contain' } }
        : undefined);
    if (error || !data?.signedUrl) return urlOrPath;
    cache.set(key, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_URL_SECONDS * 1000 });
    return data.signedUrl;
  })();
  inFlight.set(key, request);
  try {
    return await request;
  } finally {
    inFlight.delete(key);
  }
}

export function useSignedStorageUrl(
  url: string | null | undefined,
  fallbackBucket = 'media',
  width?: number,
  enabled = true,
): string | null {
  // Kis url ke liye signed mila hai, woh saath rakho: url badalte hi
  // purana signed apne aap bekaar ho jaata hai, effect mein reset
  // karke dobara render nahi karna padta.
  const [entry, setEntry] = useState<{ key: string; url: string } | null>(null);
  const key = enabled && url ? `${url}|${fallbackBucket}|${width ?? ''}` : null;
  useEffect(() => {
    if (!key || !url || !parseStorageUrl(url)) return undefined;
    let alive = true;
    void resolveSignedStorageUrl(url, fallbackBucket, width).then((signed) => {
      if (alive && signed) setEntry({ key, url: signed });
    });
    return () => { alive = false; };
  }, [key, url, fallbackBucket, width]);
  if (!enabled || !url) return null;
  if (!parseStorageUrl(url)) return url;
  return entry?.key === key ? entry.url : null;
}

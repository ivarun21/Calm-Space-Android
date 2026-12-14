/**
 * External-link allowlist for Calm Space (Varun Kumar).
 *
 * URLs that come from the database or other users (learning-resource
 * files, playlist links, client phone/email) must never be handed to
 * Linking.openURL unchecked: a stored `javascript:`, `data:`,
 * `file:` or arbitrary app-scheme URL could execute or deep-link
 * into another app. Only these shapes may leave the app:
 *   - https:// with a real host and no embedded credentials
 *   - tel: followed by a plain phone number (3-15 digits, optional +)
 *   - mailto: followed by a plain email address (no headers/query)
 * Everything else is blocked.
 */

import { Linking } from 'react-native';
import { logger } from '@/lib/logger';

const TEL_PATTERN = /^tel:\+?[0-9]{3,15}$/;
const MAILTO_PATTERN = /^mailto:[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/;

export function isSafeExternalUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const url = rawUrl.trim();
  if (!url || url.length > 2048) return false;
  // No whitespace/control characters anywhere (scheme smuggling).
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return false;

  if (TEL_PATTERN.test(url)) return true;
  if (MAILTO_PATTERN.test(url)) return true;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
  // Embedded credentials (https://user:pass@host) are a phishing shape.
  if (parsed.username || parsed.password) return false;
  return true;
}

/** Build a safe tel: URL from a stored phone number, or null. */
export function safeTelUrl(phoneNumber: unknown): string | null {
  if (typeof phoneNumber !== 'string') return null;
  const cleaned = phoneNumber.replace(/[\s()-]/g, '');
  const url = `tel:${cleaned}`;
  return isSafeExternalUrl(url) ? url : null;
}

/** Build a safe mailto: URL from a stored email address, or null. */
export function safeMailtoUrl(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const url = `mailto:${email.trim()}`;
  return isSafeExternalUrl(url) ? url : null;
}

/**
 * Open an external URL only if it passes the allowlist.
 * Returns true when the OS accepted it, false when blocked/failed.
 */
export async function openExternalUrl(rawUrl: unknown): Promise<boolean> {
  if (!isSafeExternalUrl(rawUrl)) {
    logger.warn('Blocked unsafe external URL');
    return false;
  }
  try {
    await Linking.openURL(rawUrl.trim());
    return true;
  } catch (error) {
    logger.warn('Failed to open external URL', error);
    return false;
  }
}

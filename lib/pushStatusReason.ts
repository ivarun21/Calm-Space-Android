/**
 * Band-app notification ruke to asal wajah chhoti si line mein
 * (Varun, 27 Dec 2026). Pehle har wajah par ek hi
 * "setup pending" dikhta tha, isliye pata hi nahi chalta tha
 * Firebase file app mein gayi ya nahi, API key ruki hai ya
 * phone ki Google service band hai. Token kabhi ismein nahi
 * aata, sirf error ka code/shabd.
 */
export function pushStatusReason(error: unknown): string {
  const code = String(
    (error as { code?: unknown } | null)?.code ?? '',
  ).trim();
  const message = String(
    (error as { message?: unknown } | null)?.message ?? error ?? '',
  );
  const haystack = `${code} ${message}`.toLowerCase();

  if (/firebaseapp|google-services|google services file|default firebase/.test(haystack)) {
    return 'Firebase file missing';
  }
  if (/fis_auth|api[_ ]?key|permission_denied|403/.test(haystack)) {
    return 'API key blocked';
  }
  if (/service_not_available|service unavailable|google play services|gms/.test(haystack)) {
    return 'Google service unavailable';
  }
  if (/network|timeout|timed out|unable to resolve|connection/.test(haystack)) {
    return 'network';
  }
  if (/too_many_registrations|quota|rate/.test(haystack)) {
    return 'too many tries';
  }
  // Anjaan wajah: error code hi dikha do, taaki agli baar
  // andhere mein na rahen. Code saaf-suthra hi rakho.
  const safeCode = code.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
  if (safeCode) return safeCode;
  const safeMessage = message.replace(/\s+/g, ' ').trim().slice(0, 60);
  return safeMessage || 'unknown';
}

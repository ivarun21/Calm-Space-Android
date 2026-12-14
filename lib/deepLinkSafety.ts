/**
 * Deep-link validation for Calm Space (Varun Kumar).
 *
 * The `calmspace://` scheme is browsable, so any website/app can try to
 * open arbitrary routes with arbitrary params (e.g. jumping straight to
 * admin screens or smuggling tokens). Only known route prefixes are
 * allowed through; unknown paths fall back to the home route. Query
 * params are allowlisted per name with strict value shapes — anything
 * else (tokens, passwords, redirect URLs) is dropped.
 */

const ALLOWED_PREFIXES = [
  'help',
  'reset-password',
  'settings',
  'student-register',
  'term',
  'admin',
  'expert',
  'student',
] as const;

// Params the app actually reads, with the only shapes they may take.
const ALLOWED_PARAMS: Record<string, RegExp> = {
  // Password-recovery links carry type=recovery.
  type: /^recovery$/,
  // Registration numbers / ids are short alphanumeric codes.
  registration: /^[A-Za-z0-9-]{1,32}$/,
  studentId: /^[A-Za-z0-9-]{1,64}$/,
};

export function sanitizeDeepLinkPath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string') return '/';

  let path = rawPath.trim();

  // Full URL form (calmspace://student/... or https://...): keep only
  // the pathname + query, never trust scheme/host from the sender.
  const schemeMatch = path.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(.*)$/);
  if (schemeMatch) {
    const rest = schemeMatch[1];
    const slash = rest.indexOf('/');
    // calmspace://student/home -> host is actually the first segment.
    path = slash === -1 ? `/${rest}` : `/${rest.slice(0, slash)}${rest.slice(slash)}`;
  }

  // Reject backslashes / traversal tricks outright.
  if (path.includes('\\') || path.includes('..')) return '/';

  const [pathname, queryString = ''] = path.split('?');
  const segments = pathname.split('/').filter(Boolean);

  if (segments.length === 0) return '/';
  if (!(ALLOWED_PREFIXES as readonly string[]).includes(segments[0])) {
    return '/';
  }
  // Every segment must be a plain route word (no encoded payloads).
  if (!segments.every((segment) => /^[A-Za-z0-9-_()]+$/.test(segment))) {
    return '/';
  }

  const keptParams: string[] = [];
  for (const pair of queryString.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const key = pair.slice(0, eq);
    const value = decodeURIComponent(pair.slice(eq + 1));
    const pattern = ALLOWED_PARAMS[key];
    if (pattern && pattern.test(value)) {
      keptParams.push(`${key}=${encodeURIComponent(value)}`);
    }
  }

  const cleanPath = `/${segments.join('/')}`;
  return keptParams.length ? `${cleanPath}?${keptParams.join('&')}` : cleanPath;
}

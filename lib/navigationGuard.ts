// Pure navigation-guard decisions for the root layout, testable without
// React Native. The layout supplies the current route segments, session
// state and the signed-in user's profile type; this decides whether the
// route may render, must wait for the role check, or must bounce to login.

import { normalizeRole } from './rbac';

export type ProtectedArea = 'student' | 'expert' | 'admin';

const PROTECTED_AREAS: readonly string[] = ['student', 'expert', 'admin'];

/** Profile type -> the only route area that role may open. */
export function areaForProfileType(type: string | null | undefined): ProtectedArea | null {
  switch (normalizeRole(type)) {
    case 'STUDENT':
    case 'PEER':
      return 'student';
    case 'EXPERT':
      return 'expert';
    case 'ADMIN':
      return 'admin';
    default:
      return null;
  }
}

/**
 * The protected area a route belongs to, or null for public routes
 * (login, register, reset-password, help, terms, privacy). Route groups
 * like "(public)"/"(home)" never name an area themselves.
 */
export function protectedAreaForSegments(
  segments: readonly string[],
): ProtectedArea | null {
  const first = segments.find((segment) => !segment.startsWith('('));
  return first && PROTECTED_AREAS.includes(first)
    ? (first as ProtectedArea)
    : null;
}

export type GuardDecision =
  | { action: 'allow' }
  | { action: 'wait' } // session/role still resolving: render a loader
  | { action: 'redirect-login' }
  | { action: 'role-error' }; // role fetch failed: show retry, never guess

export function decideNavigationGuard(input: {
  segments: readonly string[];
  sessionLoading: boolean;
  hasSession: boolean;
  /** undefined = not fetched yet for this user; null = fetched, no/unknown type. */
  profileType: string | null | undefined;
  roleFetchFailed: boolean;
}): GuardDecision {
  const area = protectedAreaForSegments(input.segments);
  // Public routes (login/register/reset/...) always render, including for
  // a signed-in or recovery session.
  if (!area) return { action: 'allow' };

  if (input.sessionLoading) return { action: 'wait' };
  if (!input.hasSession) return { action: 'redirect-login' };
  if (input.roleFetchFailed) return { action: 'role-error' };
  if (input.profileType === undefined) return { action: 'wait' };

  // Role mismatch (or an unknown/missing profile type) goes back to login,
  // which re-routes by verified type. Never default into an area.
  return areaForProfileType(input.profileType) === area
    ? { action: 'allow' }
    : { action: 'redirect-login' };
}

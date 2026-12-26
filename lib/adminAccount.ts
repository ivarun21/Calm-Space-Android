// Ek hi asal Admin account ki pehchan — ek hi jagah.
// Pehle ye email aur isAdminAccount ki copy adminUserManage,
// adminUpdates, adminAccountSafety, adminRoleSwitch aur
// AuthProvider me alag-alag thi. Ye file kisi aur lib file ko
// import nahi karti, isliye import cycle bhi nahi banta.

/** The one real admin account: never deletable, never demotable. */
export const ADMIN_ACCOUNT_EMAIL = 'calmspaces.admin@sgtuniversity.org';

export function isAdminAccountEmail(email: unknown): boolean {
  return typeof email === 'string'
    && email.trim().toLowerCase() === ADMIN_ACCOUNT_EMAIL;
}

/**
 * Kya ye wahi ek Admin account hai? Email se pehchano, type se
 * nahi: panel check ke liye Admin apna role Student/Peer/Expert
 * kar le to bhi ye wahi account hai, isliye us par Block, Delete
 * ya Remove Authenticator kabhi nahi dikhna chahiye. Type ADMIN
 * ho to bhi Admin hi maano (email list mein na aaya ho to bhi
 * suraksha ke liye rok lagegi). Ye sirf rokne ke liye hai —
 * Admin hone ka saboot isVerifiedAdminAccount hai, ye nahi.
 */
export function isAdminAccount(
  target: { type?: unknown; email?: unknown } | null | undefined,
): boolean {
  if (!target) return false;
  return isAdminAccountEmail(target.email)
    || (typeof target.type === 'string' && target.type.toUpperCase() === 'ADMIN');
}

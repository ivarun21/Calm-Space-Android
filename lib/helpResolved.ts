// Help request Resolved state (Batch 4, 26 Dec 2026).
//
// Wajah: help table mein abhi koi status/resolved column nahi
// hai aur Admin ko update ki permission (grant + policy) bhi
// nahi hai, isliye "resolved" sirf is phone par mark karna
// aadha fix hota — dusre phone par Admin ko woh phir
// unresolved dikhta. Client isliye taiyaar hai par DB ke bina
// tootta nahi: status column live hote hi Resolved button aur
// unresolved badge apne aap chalu ho jayenge; tab tak purana
// behaviour (list + total badge + delete) bilkul waisa hi.
// Live DB change Varun ke yes ke baad hi hoga (numbered list
// report mein hai), yahan se koi DB change nahi hota.

export type HelpStatus = 'open' | 'resolved';

/** Row resolved hai ya nahi. Column na ho to sab open hain. */
export function isHelpResolved(row: {
  status?: string | null;
} | null | undefined): boolean {
  return row?.status === 'resolved';
}

/** Status column abhi live nahi: bina uske dobara padho. */
export function isMissingHelpStatusColumn(
  error: { code?: string } | null | undefined,
): boolean {
  return error?.code === 'PGRST204' || error?.code === '42703';
}

/** Badge ki ginti: sirf unresolved (nayi/baaki) help requests. */
export function unresolvedHelpCount(
  rows: { status?: string | null }[],
): number {
  return rows.filter((row) => !isHelpResolved(row)).length;
}

/**
 * List ka order: unresolved pehle (nayi upar), resolved neeche
 * (nayi upar). Server se created_at desc aata hai, wohi order
 * dono hisso mein bana rehta hai.
 */
export function sortHelpByResolved<T extends { status?: string | null }>(
  rows: T[],
): T[] {
  return [
    ...rows.filter((row) => !isHelpResolved(row)),
    ...rows.filter((row) => isHelpResolved(row)),
  ];
}

// Report fallback (Batch 1, 26 Dec 2026).
//
// Wajah: content_reports insert fail ho to report `help` table
// mein "[Content report] ..." bankar jaati thi, aur Admin
// Reports sirf content_reports padhta tha — report wahan
// invisible thi, sirf Help tab mein ajeeb si line dikhti thi.
//
// Bina live DB change ke client-side ilaaj: fallback row ka
// format yahin ek jagah banta aur padha jaata hai. Admin
// Reports help ki inhi rows ko parse karke apni list mein
// pending report ki tarah dikhata hai, Help tab inhe chhupata
// hai, aur badge inhe Reports mein ginta hai. Report kahin
// gayab nahi hoti. 26 Dec 2026 ko Varun ki haan ke baad
// migration taiyaar hai: purani fallback rows content_reports
// mein copy hokar resolved mark hongi. Isliye resolved
// fallback row Reports/badge mein dobara nahi ginni chahiye,
// aur ek hi cheez dobara report karna galti nahi hai — woh
// pehle se report ki hui hai, fallback mein nahi jayegi.

export const CONTENT_REPORT_FALLBACK_PREFIX = '[Content report]';

/** PostgREST ilike pattern jo sirf fallback rows pakde. */
export const CONTENT_REPORT_FALLBACK_PATTERN =
  `${CONTENT_REPORT_FALLBACK_PREFIX}%`;

export interface FallbackReportFields {
  targetType: string;
  targetId: string;
  reportedUserId: string | null;
  reporterId: string;
  reason: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fallback help-row ka message — format badlo to parser bhi yahin hai. */
export function buildContentReportFallbackMessage(
  fields: FallbackReportFields,
): string {
  return (
    `${CONTENT_REPORT_FALLBACK_PREFIX} type=${fields.targetType} ` +
    `target=${fields.targetId} ` +
    `reported_user=${fields.reportedUserId ?? 'unknown'} ` +
    `reporter=${fields.reporterId} reason=${fields.reason}`
  );
}

export function isContentReportFallbackMessage(
  message: string | null | undefined,
): boolean {
  return String(message ?? '').startsWith(CONTENT_REPORT_FALLBACK_PREFIX);
}

const FALLBACK_RE =
  /^\[Content report\] type=(\S+) target=(\S+) reported_user=(\S+) reporter=(\S+) reason=(.+)$/;

/**
 * Fallback message ko report fields mein todo. Format na mile
 * to null — aisi row Reports mein zabardasti nahi ghusegi,
 * Help tab mein bhi nahi chhupegi (prefix check alag hai,
 * isliye parse fail wali row Help mein dikhti rahegi).
 */
export function parseContentReportFallbackMessage(
  message: string | null | undefined,
): FallbackReportFields | null {
  const match = FALLBACK_RE.exec(String(message ?? '').trim());
  if (!match) return null;
  const [, targetType, targetId, reportedUser, reporterId, reason] = match;
  return {
    targetType,
    targetId,
    reportedUserId: UUID_RE.test(reportedUser) ? reportedUser : null,
    reporterId: UUID_RE.test(reporterId) ? reporterId : '',
    reason: reason.trim(),
  };
}

/**
 * Ek hi cheez dobara report karne par unique rule
 * (reporter + type + target) insert rokta hai. Ye fail nahi
 * hai: report pehle se Admin ke paas hai, isliye success mano
 * aur Help fallback mein dusri copy mat bhejo.
 */
export function isAlreadyReportedError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code === '23505') return true;
  const message = String(e.message ?? '').toLowerCase();
  return message.includes('duplicate key')
    || message.includes('unique constraint');
}

/** Ek report ki pehchan: wahi reporter, wahi cheez. */
export function contentReportKey(
  reporterId: string,
  targetType: string,
  targetId: string,
): string {
  return `${reporterId}|${targetType}|${targetId}`;
}

/**
 * Resolved mark hui fallback row asal report ki copy ban
 * chuki hai; use Reports list/badge mein dobara ginna double
 * count hoga. Status column live na ho to status khaali
 * aayega aur row pehle ki tarah ginni jayegi.
 */
export function isResolvedFallbackReport(
  status: string | null | undefined,
): boolean {
  return status === 'resolved';
}

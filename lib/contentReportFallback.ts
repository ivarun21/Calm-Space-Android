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
// gayab nahi hoti. Asli DB fix (content_reports insert kyun
// fail hota hai) Varun ke yes ke bina live nahi hoga.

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

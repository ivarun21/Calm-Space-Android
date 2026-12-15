// Help request helpers: payload shape and user-facing errors.
// Raw database errors (RLS policy names, table names) must never
// reach the user; they only go to the logger.

export interface HelpSender {
  id: string;
  name?: string | null;
  type?: string | null;
}

export function buildHelpMessageRow(
  message: string,
  now = new Date(),
  sender?: HelpSender | null,
) {
  const timestamp = now.toISOString();
  return {
    message: message.trim(),
    created_at: timestamp,
    updated_at: timestamp,
    // Who asked, so admins can tell and reply. Null pre-login.
    sender_id: sender?.id ?? null,
    sender_name: sender?.name?.trim() || null,
    sender_type: sender?.type?.trim().toUpperCase() || null,
  };
}

/** True when the sender columns are not live yet: retry without them. */
export function isMissingSenderColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST204' || error?.code === '42703';
}

export function helpSendErrorMessage(error: { code?: string } | null | undefined): string {
  // 42501 = RLS / permission denied: the server is not accepting
  // help requests yet, retrying immediately will not help.
  if (error?.code === '42501') {
    return 'Help requests are not being accepted right now. Please try again later.';
  }
  return 'Failed to send your message. Please check your connection and try again.';
}

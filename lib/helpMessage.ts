// Help request helpers: payload shape and user-facing errors.
// Raw database errors (RLS policy names, table names) must never
// reach the user; they only go to the logger.

export function buildHelpMessageRow(message: string, now = new Date()) {
  const timestamp = now.toISOString();
  return {
    message: message.trim(),
    created_at: timestamp,
    updated_at: timestamp,
  };
}

export function helpSendErrorMessage(error: { code?: string } | null | undefined): string {
  // 42501 = RLS / permission denied: the server is not accepting
  // help requests yet, retrying immediately will not help.
  if (error?.code === '42501') {
    return 'Help requests are not being accepted right now. Please try again later.';
  }
  return 'Failed to send your message. Please check your connection and try again.';
}

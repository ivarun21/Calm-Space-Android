// Journal local data is device-only and belongs to the authenticated account.
// These keys are scoped for isolation, not encrypted; avoid using them as an
// authorization substitute for Supabase RLS or secure encrypted storage.
export const LEGACY_JOURNAL_KEYS = [
  'journal_text',
  'gratitude_entries',
  'journal_dark_mode',
  'journal_background',
] as const;

export type JournalField = typeof LEGACY_JOURNAL_KEYS[number];

export const journalStorageKey = (userId: string, field: JournalField): string =>
  `journal.v2.${userId}.${field}`;

export const journalStorageKeys = (userId: string): string[] =>
  LEGACY_JOURNAL_KEYS.map(field => journalStorageKey(userId, field));

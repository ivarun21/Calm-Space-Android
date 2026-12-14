// Account-specific profile photos. Older expertProfilePic_<reg>,
// persistentExpertData_<reg> and currentExpertData keys are intentionally
// not auto-read: their authenticated owner cannot be established.
export function profilePhotoStorageKey(accountId: string): string {
  return `profilePic_${accountId}`;
}

export function isValidProfilePhotoIndex(index: unknown, count: number): index is number {
  return Number.isInteger(index) && typeof index === 'number' &&
    Number.isInteger(count) && count > 0 && index >= 0 && index < count;
}

export function isConfirmedProfilePhotoUpdate(
  row: { id?: unknown; profile_picture_index?: unknown } | null,
  accountId: string,
  index: number,
): boolean {
  return row?.id === accountId && row.profile_picture_index === index;
}

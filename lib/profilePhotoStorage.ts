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

// 18 ready-made profile photos (assets/images/profile/pic1-18.png);
// index 0 is pic1. Keep in step with constants/ProfilePhotos.ts.
export const PROFILE_PICTURE_COUNT = 18;

/** Random photo for a brand-new profile that has not chosen one. */
export function randomProfilePictureIndex(): number {
  return Math.floor(Math.random() * PROFILE_PICTURE_COUNT);
}

// pic1-9 are male, pic10-18 female, same professions in the same order.
export const PROFILE_PICTURES_PER_GENDER = 9;
export type ProfilePhotoGender = 'male' | 'female';

export function genderForProfilePictureIndex(index: number): ProfilePhotoGender {
  return index >= PROFILE_PICTURES_PER_GENDER ? 'female' : 'male';
}

/** Global indices shown for one side of the Male/Female toggle. */
export function profilePictureIndicesForGender(gender: ProfilePhotoGender): number[] {
  const start = gender === 'female' ? PROFILE_PICTURES_PER_GENDER : 0;
  return Array.from({ length: PROFILE_PICTURES_PER_GENDER }, (_, i) => start + i);
}

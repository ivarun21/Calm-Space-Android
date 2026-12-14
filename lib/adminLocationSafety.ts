/** Client-side location guards; the database must still enforce ADMIN-only RLS. */
export function isAuthorizedAdminLocationViewer(
  signedInUserId: string | null | undefined,
  profile: { id?: unknown; type?: unknown } | null | undefined,
): boolean {
  return Boolean(signedInUserId && profile?.id === signedInUserId && profile?.type === 'ADMIN');
}

export function isValidLocationCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export function isConfirmedLocationDeactivation(
  row: { id?: unknown; status?: unknown } | null | undefined,
  requestedId: number,
): boolean {
  return Number.isInteger(requestedId) && row?.id === requestedId && row?.status === 'inactive';
}

import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/types/Profile';

export type EmergencyLocationShareResult =
  | { success: true }
  | { success: false; reason: 'ACCOUNT_CHANGED' | 'PERMISSION_DENIED' | 'INVALID_LOCATION' | 'LOCATION_UNAVAILABLE' | 'SAVE_FAILED' };

export function isEmergencyLocationOwner(
  sessionUserId: string | null | undefined,
  profileUserId: string | null | undefined,
  verifiedUserId: string | null | undefined,
): boolean {
  return Boolean(sessionUserId && profileUserId === sessionUserId && verifiedUserId === sessionUserId);
}

export function isValidEmergencyCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export function isConfirmedEmergencyLocationSave(saved: { id?: unknown } | null | undefined): boolean {
  return Boolean(saved && (
    (typeof saved.id === 'number' && Number.isFinite(saved.id)) ||
    (typeof saved.id === 'string' && saved.id.length > 0)
  ));
}

/** Only an explicit user action should call this function. Never track in the background.
 * Backend RLS must still enforce authenticated ownership and admin-only reads.
 */
export async function shareEmergencyLocation(
  profile: Profile | null | undefined,
  sessionUserId: string | null | undefined,
): Promise<EmergencyLocationShareResult> {
  if (!sessionUserId || !profile || profile.id !== sessionUserId) {
    return { success: false, reason: 'ACCOUNT_CHANGED' };
  }

  let coords: { latitude: number; longitude: number };
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return { success: false, reason: 'PERMISSION_DENIED' };
    }
    const position = await Location.getCurrentPositionAsync({});
    coords = position.coords;
    if (!isValidEmergencyCoordinates(coords.latitude, coords.longitude)) {
      return { success: false, reason: 'INVALID_LOCATION' };
    }
  } catch {
    return { success: false, reason: 'LOCATION_UNAVAILABLE' };
  }

  // Reverse geocoding is best-effort; it is never necessary to send coordinates.
  let address: string | null = null;
  try {
    const addressRows = await Location.reverseGeocodeAsync(coords);
    if (addressRows.length) {
      const place = addressRows[0];
      address = [place.street, place.city, place.region, place.country]
        .filter(Boolean).join(' ').trim() || null;
    }
  } catch {
    // Coordinates remain usable if an address lookup fails.
  }

  try {
    // Check current Auth identity *after* waiting for GPS/geocoding: account
    // changes must not submit another person's saved profile to the admin.
    const { data: identity, error: authError } = await supabase.auth.getUser();
    if (authError || !isEmergencyLocationOwner(sessionUserId, profile.id, identity.user?.id)) {
      return { success: false, reason: 'ACCOUNT_CHANGED' };
    }
    const { data: saved, error: saveError } = await supabase
      .from('student_locations')
      .insert([{
        student_reg: profile.registration_number,
        student_name: profile.name,
        latitude: coords.latitude,
        longitude: coords.longitude,
        address,
        shared_at: new Date().toISOString(),
        is_emergency: true,
        status: 'active',
      }])
      .select('id')
      .maybeSingle();

    if (saveError || !isConfirmedEmergencyLocationSave(saved)) {
      return { success: false, reason: 'SAVE_FAILED' };
    }
    return { success: true };
  } catch {
    // Do not log database error objects, exact coordinates or profile details.
    return { success: false, reason: 'SAVE_FAILED' };
  }
}

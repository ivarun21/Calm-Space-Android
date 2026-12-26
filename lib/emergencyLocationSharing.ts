import * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import type { Profile } from '@/types/Profile';
import { requestEventPush } from './notificationService';

export type EmergencyLocationShareResult =
  | { success: true; address?: string | null }
  | { success: false; reason: 'ACCOUNT_CHANGED' | 'PERMISSION_DENIED' | 'INVALID_LOCATION' | 'LOCATION_UNAVAILABLE' | 'SAVE_FAILED' | 'TIMEOUT' };

export const EMERGENCY_LOCATION_TIMEOUT_MS = 10000;
// Whole share flow (permission + GPS + geocode + save) budget per attempt.
export const EMERGENCY_SHARE_TIMEOUT_MS = 15000;
export const EMERGENCY_LAST_KNOWN_MAX_AGE_MS = 5 * 60 * 1000;
// A fix worse than this is only used when nothing better is available.
export const EMERGENCY_POOR_ACCURACY_METERS = 1000;
// Isse zyada galat fix par ek aur taaza fix lekar behtar wala bhejte hain,
// taaki Admin ko exact jagah dikhe, random aas-paas ki nahi.
export const EMERGENCY_EXACT_ACCURACY_METERS = 50;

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

export interface EmergencyLocationRow {
  student_reg: Profile['registration_number'];
  student_name: Profile['name'];
  latitude: number;
  longitude: number;
  address: string | null;
  is_emergency: true;
  status: 'active';
  shared_at?: string;
}

/**
 * Row sent to student_locations. shared_at is normally stamped by
 * the database default; it is only included on the fallback retry
 * for projects where that default has not been applied yet.
 */
export function buildEmergencyLocationRow(
  profile: Pick<Profile, 'registration_number' | 'name'>,
  coords: { latitude: number; longitude: number },
  address: string | null,
  sharedAt?: string,
): EmergencyLocationRow {
  const row: EmergencyLocationRow = {
    student_reg: profile.registration_number,
    student_name: profile.name,
    latitude: coords.latitude,
    longitude: coords.longitude,
    address,
    is_emergency: true,
    status: 'active',
  };
  if (sharedAt) row.shared_at = sharedAt;
  return row;
}

export interface EmergencyPositionLike {
  coords: { latitude: number; longitude: number; accuracy?: number | null };
  timestamp?: number;
}

function usablePosition(position: EmergencyPositionLike | null | undefined): boolean {
  return Boolean(position && isValidEmergencyCoordinates(
    position.coords.latitude, position.coords.longitude));
}

function accuracyOf(position: EmergencyPositionLike): number {
  const accuracy = position.coords.accuracy;
  return typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0
    ? accuracy : Number.POSITIVE_INFINITY;
}

/**
 * Prefer the fresh fix; fall back to the last known position when the
 * fresh fix is missing/invalid, or when it is very inaccurate and the
 * last known fix is both recent and more accurate.
 */
export function chooseEmergencyPosition(
  current: EmergencyPositionLike | null | undefined,
  lastKnown: EmergencyPositionLike | null | undefined,
  nowMs: number = Date.now(),
): EmergencyPositionLike | null {
  const fresh = usablePosition(current) ? current! : null;
  const last = usablePosition(lastKnown) &&
    typeof lastKnown!.timestamp === 'number' &&
    nowMs - lastKnown!.timestamp <= EMERGENCY_LAST_KNOWN_MAX_AGE_MS
    ? lastKnown! : null;
  if (!fresh) return last;
  if (last && accuracyOf(fresh) > EMERGENCY_POOR_ACCURACY_METERS &&
      accuracyOf(last) < accuracyOf(fresh)) {
    return last;
  }
  return fresh;
}

/** Reject after timeoutMs so a hung GPS fix cannot block an SOS share. */
export function withEmergencyTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('LOCATION_TIMEOUT')), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Only an explicit user action should call this function. Never track in the background.
 * Backend RLS must still enforce authenticated ownership and admin-only reads.
 */
async function shareEmergencyLocationOnce(
  profile: Profile | null | undefined,
  sessionUserId: string | null | undefined,
): Promise<EmergencyLocationShareResult> {
  if (!sessionUserId || !profile || profile.id !== sessionUserId) {
    return { success: false, reason: 'ACCOUNT_CHANGED' };
  }
  const startedAt = Date.now();

  let coords: { latitude: number; longitude: number };
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return { success: false, reason: 'PERMISSION_DENIED' };
    }
    let current: Location.LocationObject | null = null;
    try {
      current = await withEmergencyTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
        EMERGENCY_LOCATION_TIMEOUT_MS,
      );
      // Pehla fix kabhi network se aata hai aur door ka hota hai.
      // Accuracy kamzor ho to ek aur GPS fix lekar behtar wala rakho.
      if (usablePosition(current) &&
          accuracyOf(current!) > EMERGENCY_EXACT_ACCURACY_METERS) {
        // Doosra fix poore share budget ke andar hi: address + save
        // ke liye waqt bacha kar cap karo, budget kam ho to skip.
        // Usable pehla fix timeout se kabhi nahi marega.
        const reserveMs = 4000;
        const remainingMs = EMERGENCY_SHARE_TIMEOUT_MS - reserveMs -
          (Date.now() - startedAt);
        if (remainingMs >= 2000) {
          try {
            const second = await withEmergencyTimeout(
              Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
              Math.min(EMERGENCY_LOCATION_TIMEOUT_MS, remainingMs),
            );
            if (usablePosition(second) && accuracyOf(second) < accuracyOf(current!)) {
              current = second;
            }
          } catch {
            // Pehla fix hi chalega.
          }
        }
      }
    } catch {
      current = null; // Timed out or GPS failed: try the last known fix.
    }
    let lastKnown: Location.LocationObject | null = null;
    if (!usablePosition(current) ||
        accuracyOf(current!) > EMERGENCY_POOR_ACCURACY_METERS) {
      try {
        lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: EMERGENCY_LAST_KNOWN_MAX_AGE_MS,
        });
      } catch {
        lastKnown = null;
      }
    }
    const position = chooseEmergencyPosition(current, lastKnown);
    if (!position) {
      return { success: false, reason: 'LOCATION_UNAVAILABLE' };
    }
    coords = position.coords;
  } catch {
    return { success: false, reason: 'LOCATION_UNAVAILABLE' };
  }

  // Reverse geocoding is best-effort; it is never necessary to send coordinates.
  let address: string | null = null;
  try {
    const addressRows = await withEmergencyTimeout(Location.reverseGeocodeAsync(coords), 3000);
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
    // shared_at is stamped by the database default (see migration
    // 20261215_booking_cast_and_sos_location.sql); the client must not
    // send it, so a skewed device clock cannot fake the share time.
    const { data: saved, error: saveError } = await supabase
      .from('student_locations')
      .insert([buildEmergencyLocationRow(profile, coords, address)])
      .select('id')
      .maybeSingle();

    if (saveError || !isConfirmedEmergencyLocationSave(saved)) {
      // Fallback for a project where the SOS migration has not been
      // applied yet: shared_at may have no database default and the
      // inserted row may not be readable back under RLS, so the
      // confirmed insert above fails even though a plain insert is
      // allowed. A failed INSERT ... RETURNING rolls back, so this
      // retry cannot duplicate the share. Only the error code is
      // logged — never coordinates or profile details.
      logger.warn('Emergency location confirmed save failed, retrying plain insert', {
        code: saveError?.code ?? 'NO_ROW_RETURNED',
      });
      const fallbackSharedAt = new Date().toISOString();
      const { error: retryError } = await supabase
        .from('student_locations')
        .insert([buildEmergencyLocationRow(
          profile, coords, address, fallbackSharedAt,
        )]);
      if (retryError) {
        logger.warn('Emergency location save failed', { code: retryError.code });
        return { success: false, reason: 'SAVE_FAILED' };
      }
      // Same supersede step as the confirmed path: older active rows
      // go inactive so the admin sees one current SOS row. The new
      // row's id is unknown here, so older = shared before it.
      const { error: fallbackDeactivateError } = await supabase
        .from('student_locations')
        .update({ status: 'inactive' })
        .eq('student_reg', profile.registration_number)
        .eq('status', 'active')
        .lt('shared_at', fallbackSharedAt);
      if (fallbackDeactivateError) {
        logger.warn('Previous emergency locations could not be deactivated');
      }
      // Is raaste mein row id pata nahi, isliye Admin push nahi
      // banta; SOS Admin ko list/badge/realtime se dikhta hai.
      return { success: true, address };
    }

    // Supersede earlier active shares so the admin sees one current SOS
    // row per student. Done after the new row is saved: if this fails,
    // the new location is still shared (admin list is newest-first).
    // RLS allows a student to deactivate only their own active rows.
    const { error: deactivateError } = await supabase
      .from('student_locations')
      .update({ status: 'inactive' })
      .eq('student_reg', profile.registration_number)
      .eq('status', 'active')
      .neq('id', saved!.id);
    if (deactivateError) {
      // Do not log coordinates/profile details; the share itself succeeded.
      logger.warn('Previous emergency locations could not be deactivated');
    }
    // Admin ko closed-app SOS push: sirf row id jaata hai,
    // location notification mein kabhi nahi (server fixed text
    // bhejta hai aur location column padhta hi nahi).
    if (typeof saved!.id === 'string') {
      void requestEventPush('sos', saved!.id);
    }
    return { success: true, address };
  } catch {
    // Do not log database error objects, exact coordinates or profile details.
    return { success: false, reason: 'SAVE_FAILED' };
  }
}

/**
 * Share with a whole-flow timeout for the caller and one automatic
 * retry. A hung permission/GPS/network step must never leave the SOS
 * spinner running forever, but the timeout does not cancel the
 * underlying share: it stays in shareInFlight until it truly ends,
 * so a manual retry after a timeout waits for that same share
 * instead of starting a duplicate.
 */
const shareInFlight = new Map<string, Promise<EmergencyLocationShareResult>>();

export function shareEmergencyLocation(
  profile: Profile | null | undefined,
  sessionUserId: string | null | undefined,
): Promise<EmergencyLocationShareResult> {
  // shareInFlight mein underlying promise rehta hai, timeout wrapper
  // nahi: caller ko TIMEOUT milne ke baad bhi asal share chalta reh
  // sakta hai aur baad mein save ho sakta hai. Dobara tap usi
  // underlying share ko wait karega — dusra share shuru nahi hoga,
  // duplicate active row nahi banegi. Entry tabhi hategi jab asal
  // share sach mein khatam ho.
  const key = sessionUserId ?? '';
  let underlying = shareInFlight.get(key);
  if (!underlying) {
    underlying = shareEmergencyLocationWithRetry(profile, sessionUserId);
    shareInFlight.set(key, underlying);
    const clear = () => {
      if (shareInFlight.get(key) === underlying) shareInFlight.delete(key);
    };
    underlying.then(clear, clear);
  }
  return withEmergencyTimeout(underlying, EMERGENCY_SHARE_TIMEOUT_MS)
    .catch((): EmergencyLocationShareResult => ({ success: false, reason: 'TIMEOUT' }));
}

async function shareEmergencyLocationWithRetry(
  profile: Profile | null | undefined,
  sessionUserId: string | null | undefined,
): Promise<EmergencyLocationShareResult> {
  // Retry sirf poori tarah khatam hue failed attempt ke baad: ek
  // waqt par ek hi share chalta hai, isliye duplicate nahi banta.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await shareEmergencyLocationOnce(profile, sessionUserId);
    if (result.success ||
        (result.reason !== 'SAVE_FAILED' && result.reason !== 'LOCATION_UNAVAILABLE')) {
      return result;
    }
    if (attempt === 1) return result;
  }
  return { success: false, reason: 'SAVE_FAILED' };
}

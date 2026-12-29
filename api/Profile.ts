import { supabase } from "@/lib/supabase";
import {
  beginIntentionalSignOut, isIntentionalSignOut, readSessionBackup,
  saveSessionBackup,
} from "@/lib/sessionBackup";
import { AUTH_TIMEOUTS, isNetworkTimeoutError, withNetworkTimeout } from "@/lib/networkTimeout";
import { Profile } from "@/types/Profile";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { logger } from "@/lib/logger";
import { storageService } from "@/lib/storageService";
import { isConfirmedProfilePhotoUpdate } from "@/lib/profilePhotoStorage";
import { isAuthenticatedProfileOwner } from "@/lib/profileSafety";
import { PUBLIC_PROFILE_COLUMNS } from "@/lib/publicProfiles";
import { duplicateMessage } from "@/lib/accountSettings";
import { deletionFailureMessage, isAccountGoneAfterDelete, isDeletionServiceMissing } from "@/lib/accountDeletion";
import { normalizeLegacyProfile } from "@/lib/legacyProfileNormalize";

// Hardening ke baad profiles ke gupt column (PIN hash, band key)
// API se nahi milenge: select("*") chalega hi nahi. Hamesha ye
// saaf column list mango.
export const OWN_PROFILE_COLUMNS =
  "id, name, username, type, registration_number, course, phone_number, date_of_birth, email, profile_picture_index, bio";

export const useGetProfileList = (user_type: string) => {
  return useQuery({
    queryKey: ["profiles", user_type],
    queryFn: async () => {
      logger.debug(`Fetching profiles with type: ${user_type}`);
      // Directory listing: limited public columns only, never email/phone/DOB.
      // Capped: the picker renders this as one mapped list, so an
      // unbounded directory (every peer in the university) would
      // make the modal crawl.
      let { data, error } = await supabase
        .from("public_profiles")
        .select(PUBLIC_PROFILE_COLUMNS)
        .eq("type", user_type)
        .limit(200);
      if (error) {
        ({ data, error } = await supabase
          .from("profiles")
          .select(PUBLIC_PROFILE_COLUMNS)
          .eq("type", user_type)
          .limit(200));
      }
      if (error) {
        logger.error("Error fetching profiles", error);
        throw new Error("Error fetching profiles");
      }
      return (data ?? []) as Profile[];
    }
  });
};

export const useProfile = (userId: string | null | undefined) => {
  return useQuery<Profile | null>({
    queryKey: ["profile", userId],
    queryFn: async () => {
      if (!userId) return null;
      // Session gaya ho (logout/account delete) to RPC/table ko
      // haath hi mat lagao: anon call database log me
      // "permission denied" deti hai aur profile milta bhi nahi.
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user?.id !== userId) return null;

      // Own full profile via RPC once the migration is applied;
      // fall back to the direct own-row read until then.
      const rpc = await supabase.rpc("get_my_profile");
      if (!rpc.error && Array.isArray(rpc.data) && rpc.data.length > 0
          && rpc.data[0]?.id === userId) {
        return normalizeLegacyProfile(rpc.data[0]) as Profile;
      }
      const { data, error } = await supabase
        .from("profiles")
        .select(OWN_PROFILE_COLUMNS)
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        logger.error('Error fetching profile', error);
        throw new Error('Profile could not be loaded. Please try again.');
      }
      return data ? normalizeLegacyProfile(data) as Profile : null;
    },
    enabled: !!userId,
    // Profile cache se turant: dobara kholne par network ka
    // wait nahi, peeche fresh data aa jata hai. Khaali (null)
    // jawab cache mein mat rakho: login ke pal session na mila
    // ho to null 5 minute chipak jata tha aur asal Admin ko bhi
    // "Support Team access required" dikhta tha (29 Dec 2026).
    staleTime: (query) => (query.state.data ? 5 * 60 * 1000 : 0),
  });
};

export const useUpdateProfilePicture = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { id: string; profilePictureIndex: number }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      if (!Number.isInteger(data.profilePictureIndex) || data.profilePictureIndex < 0) {
        throw new Error('Invalid profile photo selection');
      }

      const { error, data: updatedProfile } = await supabase
        .from("profiles")
        .update({
          profile_picture_index: data.profilePictureIndex,
        })
        .eq("id", data.id)
        .select(OWN_PROFILE_COLUMNS)
        .maybeSingle();

      if (error) throw new Error('Profile photo update failed');
      if (!isConfirmedProfilePhotoUpdate(updatedProfile, data.id, data.profilePictureIndex)) {
        throw new Error('Profile photo update was not confirmed');
      }
      return updatedProfile;
    },

    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', variables.id],
      });
      logger.info('Profile picture updated successfully');
    },

    onError: (error) => {
      logger.error('Error updating profile picture', error);
    },
  });
};

// Account deletion: storage first, then server deletes rows + auth user.
// Staged, not a transaction; earlier steps cannot roll back.
export const useDeleteAccount = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (userId: string) => {
      // Verify the active account before a destructive action.
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !identity.user || identity.user.id !== userId) {
        throw new Error('Authenticated account does not match deletion request');
      }

      // Remove owned uploads first, but never let a media-cleanup
      // failure block deleting the account itself: the server RPC
      // also removes storage objects owned by the account. (This
      // hard stop was one reason deletion kept failing.)
      try {
        await storageService.cleanupUserStorage(userId);
      } catch {
        logger.warn('Storage cleanup incomplete; continuing account deletion');
      }

      // An account switch during Storage cleanup must never delete the old
      // account's profile using another active session.
      const { data: freshIdentity, error: freshIdentityError } = await supabase.auth.getUser();
      if (freshIdentityError || freshIdentity.user?.id !== userId) {
        throw new Error('Account changed during deletion');
      }

      // Server deletes rows + auth user in retry-safe order; the
      // client must not delete the profile first. The RPC is live
      // and own-account-only, so it goes first; the Edge Function
      // (not deployed yet) is only a timed fallback, never a hang.
      const { data: rpcDeleted, error: rpcError } =
        await supabase.rpc('delete_my_account');
      if (rpcError || rpcDeleted !== true) {
        // The delete may have committed while its response was lost:
        // if the server now says this session's user is gone, the
        // account really is deleted — never report failure (the user
        // would retry against a gone account and login would fail).
        const { data: after, error: afterError } = await supabase.auth.getUser();
        if (isAccountGoneAfterDelete(afterError?.status, !!after?.user)) {
          const { error: signOutError } =
            beginIntentionalSignOut(); await supabase.auth.signOut({ scope: 'local' });
          return { success: true, signOutFailed: !!signOutError };
        }
        logger.warn('delete_my_account RPC failed, trying Edge Function',
          rpcError?.code ?? 'not-confirmed');
        let status: number | null | undefined;
        let edgeOk = false;
        try {
          const invoke = supabase.functions.invoke('delete-user-auth', {
            body: { confirm: 'DELETE_MY_ACCOUNT' },
          });
          const timeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 15000));
          const { data: authDeletion, error: authDeletionError } =
            await Promise.race([invoke, timeout]);
          status = (authDeletionError as { context?: { status?: number } } | null)
            ?.context?.status;
          edgeOk = !authDeletionError && authDeletion?.success === true;
        } catch {
          edgeOk = false;
        }
        if (!edgeOk) {
          throw new Error(deletionFailureMessage(
            isDeletionServiceMissing(status, rpcError?.code)
              ? 'service-unavailable' : 'unknown',
          ));
        }
      }

      // Clear device credentials without depending on a now-deleted
      // server user. The account is already deleted at this point, so a
      // sign-out failure is a warning on a successful deletion, never a
      // failed deletion the user might retry against a gone account.
      beginIntentionalSignOut();
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      return { success: true, signOutFailed: !!signOutError };
    },
    // No success toast/navigation here: the caller first removes local
    // account data, then reports success (with a warning when sign-out
    // failed) and navigates. Reporting success before local cleanup
    // would leave private drafts behind on a "deleted" account.
    onSuccess: () => {
      queryClient.clear();
    },
    onError: (error: any) => {
      logger.error('Error deleting account', error);
    }
  });
};

/**
 * Thrown when an existence check itself fails (network/RPC error).
 * Callers must ask the user to retry: a failed check is neither
 * "taken" nor "available", and claiming either would be a lie.
 */
export class ExistenceCheckError extends Error {
  constructor(label: string) {
    super(`${label} could not be verified. Please check your connection and try again.`);
    this.name = 'ExistenceCheckError';
  }
}

const isMissingFunction = (error: { code?: string } | null): boolean =>
  error?.code === 'PGRST202' || error?.code === '42883';

/**
 * checkUsernameExists - Securely check if a username is taken.
 * Throws ExistenceCheckError when the check cannot be completed.
 */
export const checkUsernameExists = async (username: string): Promise<boolean> => {
  let data: unknown;
  let error: { code?: string } | null;
  try {
    ({ data, error } = await supabase.rpc('check_username_exists', {
      username_to_check: username
    }));
  } catch (err) {
    logger.error('Exception checking username', err);
    throw new ExistenceCheckError('Username');
  }
  if (error) {
    // No direct-table fallback: anonymous profile reads are an
    // enumeration hole.
    logger.error('Error checking username', error);
    throw new ExistenceCheckError('Username');
  }
  return !!data;
};

/**
 * checkRegistrationNumberExists - Securely check if a registration
 * number is taken. Throws ExistenceCheckError when the check
 * cannot be completed.
 */
export const checkRegistrationNumberExists = async (regNo: string): Promise<boolean> => {
  // Reject malformed/overflowing registration numbers before any lookup.
  if (!/^\d+$/.test(regNo)) return true;
  const regNum = Number(regNo);
  if (!Number.isSafeInteger(regNum)) return true;

  let data: unknown;
  let error: { code?: string } | null;
  try {
    ({ data, error } = await withNetworkTimeout(
      supabase.rpc('check_registration_exists', { reg_to_check: regNum }),
      AUTH_TIMEOUTS.lookupMs,
      'Registration number check',
    ));
  } catch (err) {
    logger.error('Exception checking registration number', err);
    // Timeout stays distinguishable so signup can say "taking too
    // long, try again" instead of a generic failure.
    if (isNetworkTimeoutError(err)) throw err;
    throw new ExistenceCheckError('Registration number');
  }
  if (error) {
    logger.error('Error checking registration number', error);
    throw new ExistenceCheckError('Registration number');
  }
  return !!data;
};


// Wajah (29 Dec 2026): AuthProvider screen par backup session
// rakhta hai, lekin Supabase client ka asal session khaali ya
// purana ho sakta hai. Save sirf getSession() dekhkar "session
// expired" bol deta tha, backup restore/refresh try hi nahi
// hota tha — isliye login hone par bhi Update Profile atakta
// tha. Ab save se pehle backup se session wapas lagakar refresh
// pakka karo; sirf woh bhi fail ho tab expired bolo. Koi
// user/data delete nahi hota, sirf apna session taaza hota hai.
const ensureProfileSession = async (userId: string): Promise<boolean> => {
  const usable = (session: { user?: { id?: string }; expires_at?: number } | null) =>
    !!session && isAuthenticatedProfileOwner(userId, session.user?.id)
    && (!session.expires_at || session.expires_at * 1000 > Date.now() + 30_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (usable(data.session)) return true;
    if (!isIntentionalSignOut()) {
      const backup = await readSessionBackup().catch(() => null);
      if (backup && isAuthenticatedProfileOwner(userId, backup.user.id)) {
        const restored = await supabase.auth.setSession({
          access_token: backup.access_token,
          refresh_token: backup.refresh_token,
        }).catch(() => null);
        if (usable(restored?.data.session ?? null)) return true;
        const refreshed = await supabase.auth.refreshSession({
          refresh_token: backup.refresh_token,
        }).catch(() => null);
        if (usable(refreshed?.data.session ?? null)) {
          void saveSessionBackup(refreshed!.data.session!).catch(() => undefined);
          return true;
        }
      } else if (data.session && isAuthenticatedProfileOwner(userId, data.session.user.id)) {
        const refreshed = await supabase.auth.refreshSession().catch(() => null);
        if (usable(refreshed?.data.session ?? null)) return true;
      }
    }
    // AuthProvider ka restore peeche chal raha ho sakta hai:
    // thoda ruk kar dobara dekho, turant expired mat bolo.
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return false;
};

/** Edit own profile details (username/phone/faculty/DOB from Settings). */
export const useUpdateProfileDetails = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      id: string;
      registrationNumber?: string;
      phoneNumber?: string;
      username?: string;
      course?: string;
      dateOfBirth?: string;
    }) => {
      // Identity local session se: getUser() network call fail ho
      // to sahi user bhi save par atak jata tha (29 Dec 2026).
      // Asal suraksha database RLS/trigger ki hai, dusre account
      // ki row yahan se bhi update nahi hogi.
      if (!(await ensureProfileSession(data.id))) {
        throw new Error('Your session has expired. Please log in again.');
      }
      // phone_number database mein text hai: number bhejne par
      // save fail hota tha aur error connection jaisa lagta tha.
      // Registration number wala column hai, woh number hi jayega.
      const fields: Array<[string, Record<string, unknown>]> = [];
      if (data.registrationNumber !== undefined) fields.push(['registration number', { registration_number: Number(data.registrationNumber) }]);
      if (data.phoneNumber !== undefined) fields.push(['phone number', { phone_number: String(data.phoneNumber) }]);
      if (data.dateOfBirth !== undefined) fields.push(['date of birth', { date_of_birth: data.dateOfBirth }]);
      if (data.username !== undefined) fields.push(['username', { username: data.username }]);
      if (data.course !== undefined) fields.push(['faculty', { course: data.course }]);
      if (!fields.length) throw new Error('Nothing to save');
      const savePatch = async (patch: Record<string, unknown>, retried = false): Promise<any> => {
        const { data: row, error } = await supabase
          .from("profiles").update(patch).eq("id", data.id).select(OWN_PROFILE_COLUMNS).maybeSingle();
        if (error || !row) {
          // Purana token server par ruke to ek baar backup se
          // session taaza karke wahi save dobara try karo.
          const raw = `${(error as { code?: string } | null)?.code ?? ''} ${error?.message ?? ''}`;
          if (!retried && /401|jwt|session|expired|unauthorized/i.test(raw)
            && await ensureProfileSession(data.id)) {
            return savePatch(patch, true);
          }
          throw error ?? new Error('Profile row not found');
        }
        return row;
      };
      let updated: Awaited<ReturnType<typeof savePatch>> | null = null;
      try {
        updated = await savePatch(Object.assign({}, ...fields.map(([, patch]) => patch)));
      } catch (firstError) {
        // Ek field fail ho to baaki sahi details bhi na rukein:
        // ek-ek karke save karo, jo fail ho usi ka saaf error do.
        // Koi user/data delete nahi hota, sirf apni row update hai.
        if (fields.length < 2) {
          throw new Error(duplicateMessage(firstError)
            ?? (firstError instanceof Error ? firstError.message : 'Your details could not be saved. Please try again.'));
        }
        for (const [label, patch] of fields) {
          try {
            updated = await savePatch(patch);
          } catch (fieldError) {
            const dup = duplicateMessage(fieldError);
            if (dup) throw new Error(dup);
            const raw = fieldError instanceof Error
              ? fieldError.message
              : String((fieldError as { message?: string } | null)?.message ?? '');
            throw new Error(/foreign key|violates|linked/i.test(raw)
              ? `This ${label} is linked to your old records and could not be changed. Please contact the support team.`
              : `Your ${label} could not be saved. Please check it and try again.`);
          }
        }
      }
      if (!updated) throw new Error('Your details could not be saved. Please try again.');
      if (data.registrationNumber !== undefined && String(updated.registration_number) !== data.registrationNumber) throw new Error('Your registration number could not be saved. Please check it and try again.');
      if (data.phoneNumber !== undefined && String(updated.phone_number).replace(/\D/g, '').slice(-10) !== data.phoneNumber) throw new Error('Your phone number could not be saved. Please check it and try again.');
      if (data.username !== undefined && updated.username !== data.username) throw new Error('Your username could not be saved. Please check it and try again.');
      if (data.dateOfBirth !== undefined && String(updated.date_of_birth).slice(0, 10) !== data.dateOfBirth) throw new Error('Your date of birth could not be saved. Please check it and try again.');
      return updated;
    },
    onSuccess: async (updated, variables) => {
      queryClient.setQueryData(['profile', variables.id], updated);
      await queryClient.invalidateQueries({ queryKey: ['profile', variables.id] });
    },
  });
};

/**
 * Phone duplicate check. Until the RPC migration is applied the
 * missing-function error alone returns false (do not block saving);
 * any other failure throws ExistenceCheckError so the caller can
 * ask for a retry instead of guessing.
 */
export const checkPhoneExists = async (phone: string): Promise<boolean> => {
  if (!/^\d{10}$/.test(phone)) return true;
  let data: unknown;
  let error: { code?: string } | null;
  try {
    ({ data, error } = await supabase.rpc('check_phone_exists', {
      phone_to_check: Number(phone),
    }));
  } catch (err) {
    logger.error('Exception checking phone number', err);
    throw new ExistenceCheckError('Phone number');
  }
  if (error) {
    if (isMissingFunction(error)) return false;
    logger.error('Error checking phone number', error);
    throw new ExistenceCheckError('Phone number');
  }
  return !!data;
};

/** Edit own bio (max 300 chars) with owner check and confirmed write. */
export const useUpdateBio = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: { id: string; bio: string }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      const bio = data.bio.trim().slice(0, 300);
      const { data: updated, error } = await supabase
        .from("profiles")
        .update({ bio: bio || null })
        .eq("id", data.id)
        .select(OWN_PROFILE_COLUMNS)
        .maybeSingle();
      if (error || !updated || (updated.bio ?? '') !== bio) {
        throw new Error('Bio could not be saved');
      }
      return updated;
    },
    onSuccess: async (updated, variables) => {
      queryClient.setQueryData(['profile', variables.id], updated);
      await queryClient.invalidateQueries({ queryKey: ['profile', variables.id] });
    },
  });
};

import { supabase } from "@/lib/supabase";
import { AUTH_TIMEOUTS, isNetworkTimeoutError, withNetworkTimeout } from "@/lib/networkTimeout";
import { Profile } from "@/types/Profile";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Toast from "react-native-toast-message";
import { logger } from "@/lib/logger";
import { storageService } from "@/lib/storageService";
import { isConfirmedProfilePhotoUpdate } from "@/lib/profilePhotoStorage";
import { isAuthenticatedProfileOwner, isConfirmedProfileDetailsUpdate } from "@/lib/profileSafety";
import { PUBLIC_PROFILE_COLUMNS } from "@/lib/publicProfiles";
import { duplicateMessage } from "@/lib/accountSettings";
import { deletionFailureMessage, isAccountGoneAfterDelete, isDeletionServiceMissing } from "@/lib/accountDeletion";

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
        return rpc.data[0] as Profile;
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
      return data as Profile;
    },
    enabled: !!userId,
  });
};

export const useSaveProfileChanges = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: { id: string; username: string; name: string }) => {
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }

      const { error, data: updatedProfile } = await supabase
        .from("profiles")
        .update({
          username: data.username,
          name: data.name,
        })
        .eq("id", data.id)
        .select(OWN_PROFILE_COLUMNS)
        .maybeSingle();

      if (error) throw new Error('Profile changes could not be saved');
      if (!isConfirmedProfileDetailsUpdate(updatedProfile, data)) {
        throw new Error('Profile changes were not confirmed');
      }
      return updatedProfile;
    },

    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ['profile', variables.id],
      });
      Toast.show({
        type: 'success',
        text1: 'Changes saved',
        text2: 'Your profile was updated successfully.',
        position: 'bottom',
      });
    },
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
            await supabase.auth.signOut({ scope: 'local' });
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
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !isAuthenticatedProfileOwner(data.id, identity?.user?.id)) {
        throw new Error('Cannot update another account');
      }
      const patch: Record<string, unknown> = {};
      if (data.registrationNumber !== undefined) patch.registration_number = Number(data.registrationNumber);
      if (data.phoneNumber !== undefined) patch.phone_number = Number(data.phoneNumber);
      if (data.username !== undefined) patch.username = data.username;
      if (data.course !== undefined) patch.course = data.course;
      if (data.dateOfBirth !== undefined) patch.date_of_birth = data.dateOfBirth;
      if (!Object.keys(patch).length) throw new Error('Nothing to save');
      const { data: updated, error } = await supabase
        .from("profiles").update(patch).eq("id", data.id).select(OWN_PROFILE_COLUMNS).maybeSingle();
      if (error || !updated) throw new Error(duplicateMessage(error) ?? 'Your details could not be saved. Please try again.');
      if (data.registrationNumber !== undefined && String(updated.registration_number) !== data.registrationNumber) throw new Error('Profile details could not be saved');
      if (data.phoneNumber !== undefined && String(updated.phone_number) !== data.phoneNumber) throw new Error('Profile details could not be saved');
      if (data.username !== undefined && updated.username !== data.username) throw new Error('Profile details could not be saved');
      if (data.dateOfBirth !== undefined && String(updated.date_of_birth).slice(0, 10) !== data.dateOfBirth) throw new Error('Profile details could not be saved');
      return updated;
    },
    onSuccess: async (_, variables) => {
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
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['profile', variables.id] });
    },
  });
};

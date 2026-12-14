import { supabase } from "@/lib/supabase";
import { Profile } from "@/types/Profile";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert } from "react-native";
import Toast from "react-native-toast-message";
import { logger } from "@/lib/logger";
import { storageService } from "@/lib/storageService";
import { isConfirmedProfilePhotoUpdate } from "@/lib/profilePhotoStorage";
import { isAuthenticatedProfileOwner, isConfirmedProfileDetailsUpdate } from "@/lib/profileSafety";

export const useGetProfileList = (user_type: string) => {
  return useQuery({
    queryKey: ["profiles", user_type],
    queryFn: async () => {
      logger.debug(`Fetching profiles with type: ${user_type}`);
      const { data, error } = await supabase.from("profiles").select("*").eq("type", user_type);
      if (error) {
        logger.error("Error fetching profiles", error);
        throw new Error("Error fetching profiles");
      }
      return data as Profile[];
    }
  });
};

export const useProfile = (userId: string | null | undefined) => {
  return useQuery<Profile | null>({
    queryKey: ["profile", userId],
    queryFn: async () => {
      if (!userId) return null;

      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        logger.error('Error fetching profile', error);
        throw new Error(error.message);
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
        .select()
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
        .select()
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

/**
 * Account deletion is a staged workflow, NOT a transaction.
 * Storage cleanup precedes profile/auth deletion. If any step fails the
 * process stops, but earlier Storage operations cannot be rolled back.
 * A future server-side deletion coordinator and deployed RLS/FK checks
 * are required to verify complete deletion end-to-end.
 */
export const useDeleteAccount = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (userId: string) => {
      // Verify the active account before a destructive action.
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !identity.user || identity.user.id !== userId) {
        throw new Error('Authenticated account does not match deletion request');
      }

      // Remove owned uploads before deleting their owning profile.
      await storageService.cleanupUserStorage(userId);

      // An account switch during Storage cleanup must never delete the old
      // account's profile using another active session.
      const { data: freshIdentity, error: freshIdentityError } = await supabase.auth.getUser();
      if (freshIdentityError || freshIdentity.user?.id !== userId) {
        throw new Error('Account changed during deletion');
      }

      // Existing database cascade/RLS behavior still needs live verification.
      const { data: deletedProfile, error: profileError } = await supabase
        .from("profiles")
        .delete()
        .eq("id", userId)
        .select("id")
        .maybeSingle();
      if (profileError || deletedProfile?.id !== userId) {
        logger.error('Failed to delete profile record');
        throw new Error('Profile deletion failed');
      }

      // Supabase Functions invoke returns { error } for HTTP errors. It does
      // not necessarily throw, so never report success without confirmation.
      const { data: authDeletion, error: authDeletionError } =
        await supabase.functions.invoke('delete-user-auth');
      if (authDeletionError || authDeletion?.success !== true) {
        throw new Error('Account deletion could not be confirmed by the server');
      }

      // Clear device credentials without depending on a now-deleted server user.
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) {
        throw new Error('Account deleted, but local session cleanup failed');
      }

      return { success: true };
    },
    onSuccess: () => {
      queryClient.clear();
      Toast.show({
        type: 'success',
        text1: 'Account Deleted',
        text2: 'Your account has been deleted.',
        position: 'bottom',
      });
      router.replace("/");
    },
    onError: (error: any) => {
      logger.error('Error deleting account', error);
      Alert.alert('Error', 'Failed to delete account data. Please contact support.');
    }
  });
};

/**
 * checkUsernameExists - Securely check if a username is taken
 */
export const checkUsernameExists = async (username: string): Promise<boolean> => {
  try {
    const { data, error } = await supabase.rpc('check_username_exists', {
      username_to_check: username
    });

    if (error) {
      logger.error('Error checking username', error);
      // Fallback: search restricted by RLS
      const { count, error: lookupError } = await supabase
        .from("profiles")
        .select("id", { count: 'exact', head: true })
        .eq("username", username);
      if (lookupError || typeof count !== 'number') {
        logger.warn('Username availability could not be verified');
        return true; // Fail closed: do not treat an unavailable lookup as unique.
      }
      return count > 0;
    }

    return !!data;
  } catch (err) {
    logger.error('Exception checking username', err);
    return true; // Safe fallback: assume taken
  }
};

/**
 * checkRegistrationNumberExists - Securely check if a registration number is taken
 */
export const checkRegistrationNumberExists = async (regNo: string): Promise<boolean> => {
  try {
    // Reject malformed/overflowing registration numbers before any lookup.
    if (!/^\d+$/.test(regNo)) return true;
    const regNum = Number(regNo);
    if (!Number.isSafeInteger(regNum)) return true;

    const { data, error } = await supabase.rpc('check_registration_exists', {
      reg_to_check: regNum
    });

    if (error) {
      logger.error('Error checking registration number', error);
      // Fallback
      const { count, error: lookupError } = await supabase
        .from("profiles")
        .select("id", { count: 'exact', head: true })
        .eq("registration_number", regNum);
      if (lookupError || typeof count !== 'number') {
        logger.warn('Registration availability could not be verified');
        return true; // Fail closed when both checks are unavailable.
      }
      return count > 0;
    }

    return !!data;
  } catch (err) {
    logger.error('Exception checking registration number', err);
    return true; // Safe fallback
  }
};


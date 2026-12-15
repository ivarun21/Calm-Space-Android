import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Notification } from "@/types/Notification";
import { audiencesForProfile, visibleAnnouncements } from "@/lib/announcements";
import { logger } from "@/lib/logger";
import {
  isAuthenticatedNotificationOwner,
  isAuthorizedNotificationAuthor,
  isValidNotificationDraft,
  isConfirmedNotificationInsert,
  isConfirmedNotificationDelete,
  isConfirmedNotificationUpdate,
} from "@/lib/notificationAccessSafety";

async function getAuthenticatedId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user?.id ?? null;
}

export const useNotificationsByExpertId = (expertId: string | null | undefined) => {
  return useQuery<Notification[]>({
    queryKey: ["notifications", expertId],
    queryFn: async () => {
      if (!expertId) return [];
      if (!isAuthenticatedNotificationOwner(expertId, await getAuthenticatedId())) {
        throw new Error('Cannot load another account\'s notifications');
      }

      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("sender_id", expertId)
        .order("created_at", { ascending: false });

      if (error) throw new Error('Unable to load notifications');
      if (!isAuthenticatedNotificationOwner(expertId, await getAuthenticatedId())) {
        throw new Error('Account changed while loading notifications');
      }
      return (data ?? []).filter((row) => row.sender_id === expertId) as Notification[];
    },
    enabled: !!expertId,
  });
};

export const useInsertNotification = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (newNotification: Omit<Notification, "id">) => {
      const senderId = await getAuthenticatedId();
      if (!isAuthenticatedNotificationOwner(newNotification.sender_id, senderId) ||
          !isValidNotificationDraft(newNotification)) {
        throw new Error('Invalid announcement or account');
      }

      // Never trust caller-provided sender name or role. Validate the role
      // against a fresh profile read before attempting to save.
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, name, type')
        .eq('id', senderId!)
        .maybeSingle();
      if (profileError || !profile || !isAuthorizedNotificationAuthor(senderId, profile, newNotification.sender_type)) {
        throw new Error('Announcement permission could not be verified');
      }
      if (!isAuthenticatedNotificationOwner(senderId, await getAuthenticatedId())) {
        throw new Error('Account changed while preparing announcement');
      }

      const announcement: Omit<Notification, 'id'> = {
        sender_id: senderId!,
        sender_name: (profile.name as string).trim(),
        sender_type: newNotification.sender_type,
        receiver_type: newNotification.receiver_type,
        title: newNotification.title.trim(),
        message: newNotification.message.trim(),
        priority: newNotification.priority,
        is_read: false,
        created_at: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from("notifications")
        .insert([announcement])
        .select()
        .maybeSingle();

      if (error || !isConfirmedNotificationInsert(data, announcement)) {
        throw new Error('Announcement save was not confirmed');
      }
      return data as Notification;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications", data.sender_id] });
    },
  });
};

export const useDeleteNotification = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const senderId = await getAuthenticatedId();
      if (!id || !senderId) throw new Error('Sign in before deleting an announcement');

      const { data, error } = await supabase
        .from("notifications")
        .delete()
        .eq("id", id)
        .eq("sender_id", senderId)
        .select('id')
        .maybeSingle();

      if (error || !isConfirmedNotificationDelete(data, id)) {
        throw new Error('Announcement deletion was not confirmed');
      }
      return { id, senderId };
    },
    onSuccess: ({ senderId }) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications", senderId] });
      void queryClient.invalidateQueries({ queryKey: ["announcements"] });
    },
  });
};

/** Edit one of your own announcements (author-only, confirmed write). */
export const useUpdateNotification = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      title: string;
      message: string;
      receiver_type: Notification['receiver_type'];
      priority: Notification['priority'];
    }) => {
      const senderId = await getAuthenticatedId();
      if (!input.id || !senderId) throw new Error('Sign in before editing an announcement');
      const draft = {
        sender_id: senderId,
        sender_type: 'EXPERT' as const,
        receiver_type: input.receiver_type,
        title: input.title.trim(),
        message: input.message.trim(),
        priority: input.priority,
      };
      if (!isValidNotificationDraft(draft)) throw new Error('Invalid announcement');
      const { data, error } = await supabase
        .from('notifications')
        .update({
          title: draft.title,
          message: draft.message,
          receiver_type: draft.receiver_type,
          priority: draft.priority,
        })
        .eq('id', input.id)
        .eq('sender_id', senderId)
        .select()
        .maybeSingle();
      if (error || !isConfirmedNotificationUpdate(data, { ...draft, id: input.id })) {
        throw new Error('Announcement update was not confirmed');
      }
      return data as Notification;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications', data.sender_id] });
      void queryClient.invalidateQueries({ queryKey: ['announcements'] });
    },
  });
};

/** Announcements addressed to this profile's audience (receiver side). */
export const useAnnouncements = (profileType: string | null | undefined) => {
  const audiences = audiencesForProfile(profileType);
  return useQuery<Notification[]>({
    queryKey: ["announcements", audiences.join(",")],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, sender_id, sender_name, sender_type, receiver_type, title, message, priority, is_read, created_at")
        .in("receiver_type", audiences)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) {
        // Keep the real cause in logs (missing table/policy shows up
        // here as a PostgREST code) instead of hiding it entirely.
        logger.warn('Announcements query failed', error.code ?? error.message);
        throw new Error('Unable to load announcements');
      }
      return visibleAnnouncements((data ?? []) as Notification[], profileType, 20);
    },
    enabled: !!profileType,
    retry: 2,
    staleTime: 1000 * 60 * 5,
  });
};

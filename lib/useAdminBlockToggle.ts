import { useCallback } from 'react';
import { Alert } from '@/lib/appAlert';
import { useBlockedUsers } from '@/lib/useBlockedUsers';

/**
 * Admin block/unblock, har jagah ek jaisa: users list, community
 * three dots, help popup. Existing user_blocks system hi istemal
 * hota hai — blocked user ke message/community post admin ko nahi
 * dikhte aur notification bhi band rehti hai.
 */
export function useAdminBlockToggle(adminId: string | null) {
  const { blockedIds, block, unblock } = useBlockedUsers(adminId);

  const toggleBlock = useCallback((targetId: string, targetName: string) => {
    if (!adminId || !targetId || targetId === adminId) return;
    const isBlocked = blockedIds.has(targetId);
    Alert.alert(
      isBlocked ? 'Unblock user?' : 'Block user?',
      isBlocked
        ? `${targetName} will be able to message you again and their community posts will show again.`
        : `${targetName} will not be able to message you, and their community posts will be hidden from you. You can unblock anytime.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isBlocked ? 'Unblock' : 'Block',
          style: isBlocked ? 'default' : 'destructive',
          onPress: async () => {
            const ok = isBlocked ? await unblock(targetId) : await block(targetId);
            Alert.alert(
              ok ? 'Done' : 'Could not save',
              ok
                ? `${targetName} has been ${isBlocked ? 'unblocked' : 'blocked'}.`
                : 'Please check your connection and try again.',
            );
          },
        },
      ],
    );
  }, [adminId, blockedIds, block, unblock]);

  return { blockedIds, toggleBlock };
}

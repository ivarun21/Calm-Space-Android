import { useCallback, useRef } from 'react';
import { Alert } from '@/lib/appAlert';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { setAdminBlock } from '@/lib/adminUpdates';
import { setLocalBlockedId } from '@/lib/userSafety';
import { recordAudit } from '@/lib/integrity';

/**
 * Admin block/unblock, har jagah ek jaisa: users list, community
 * three dots, help popup, chat options.
 *
 * Admin block personal block se alag hai: blocked user logout ho
 * jata hai aur admin ke unblock karne tak login nahi kar pata
 * (database RPC + login jaanch). Uske purane message kahin hide
 * nahi hote — admin ko sab dikhta rehta hai. Expert ka Student/
 * Peer block bhi account block hai (server trigger); Student/
 * Peer ka apna block personal hai, usse login band nahi hota.
 */
export function useAdminBlockToggle(adminId: string | null) {
  const { blockedIds, reloadBlocked } = useBlockedUsers(adminId);
  // Per-target in-flight lock: a double tap (or tapping Block in
  // two places at once) must not run the toggle twice.
  const inFlight = useRef(new Set<string>());

  const toggleBlock = useCallback((targetId: string, targetName: string) => {
    if (!adminId || !targetId || targetId === adminId) return;
    if (inFlight.current.has(targetId)) return;
    const isBlocked = blockedIds.has(targetId);
    Alert.alert(
      isBlocked ? 'Unblock user?' : 'Block user?',
      isBlocked
        ? `${targetName} will be able to sign in and use the app again.`
        : `${targetName} will be signed out and will not be able to sign in until you unblock them. Their old messages will stay visible to you.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isBlocked ? 'Unblock' : 'Block',
          style: isBlocked ? 'default' : 'destructive',
          onPress: async () => {
            if (inFlight.current.has(targetId)) return;
            inFlight.current.add(targetId);
            try {
            const result = await setAdminBlock(adminId, targetId, !isBlocked);
            if (result.ok) {
              // Device list bhi milao, warna unblock ke baad bhi
              // purani local list blocked dikhati rahegi.
              await setLocalBlockedId(adminId, targetId, !isBlocked);
              void recordAudit(isBlocked ? 'user.unblock' : 'user.block', 'profiles', targetId);
            }
            await reloadBlocked();
            Alert.alert(
              result.ok ? 'Done' : 'Could not save',
              result.ok
                ? `${targetName} has been ${isBlocked ? 'unblocked' : 'blocked'}.`
                : result.error,
            );
            } finally {
              inFlight.current.delete(targetId);
            }
          },
        },
      ],
    );
  }, [adminId, blockedIds, reloadBlocked]);

  return { blockedIds, toggleBlock };
}

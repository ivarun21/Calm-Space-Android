/**
 * Blocked-user state for the signed-in account (Varun Kumar).
 * Reloads on account switch so one account's blocks never leak into
 * another account's feed on a shared device.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { blockUser, loadBlockedIds, unblockUser } from '@/lib/userSafety';
import { setBlockedSenderIds } from '@/lib/notificationNavigation';

export function useBlockedUsers(viewerId: string | null) {
  const [blockedIds, setBlockedIds] = useState<ReadonlySet<string>>(new Set());
  const activeViewer = useRef(viewerId);
  activeViewer.current = viewerId;

  const reload = useCallback(async () => {
    if (!viewerId) {
      setBlockedIds(new Set());
      setBlockedSenderIds(new Set());
      return;
    }
    const ids = await loadBlockedIds(viewerId);
    if (activeViewer.current === viewerId) {
      setBlockedIds(ids);
      // Foreground message notifications from blocked senders stay silent.
      setBlockedSenderIds(ids);
    }
  }, [viewerId]);

  useEffect(() => {
    setBlockedIds(new Set());
    void reload();
  }, [reload]);

  const block = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await blockUser(viewerId, blockedId);
      // Reflect the real stored state even when the server write failed:
      // the device list already hides this author.
      if (activeViewer.current === viewerId) await reload();
      return ok;
    },
    [viewerId, reload],
  );

  const unblock = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await unblockUser(viewerId, blockedId);
      // A failed server unblock means the server copy still blocks; the
      // reload shows that instead of pretending the unblock succeeded.
      if (activeViewer.current === viewerId) await reload();
      return ok;
    },
    [viewerId, reload],
  );

  return { blockedIds, block, unblock, reloadBlocked: reload };
}

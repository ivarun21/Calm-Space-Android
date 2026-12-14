/**
 * Blocked-user state for the signed-in account (Varun Kumar).
 * Reloads on account switch so one account's blocks never leak into
 * another account's feed on a shared device.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { blockUser, loadBlockedIds, unblockUser } from '@/lib/userSafety';

export function useBlockedUsers(viewerId: string | null) {
  const [blockedIds, setBlockedIds] = useState<ReadonlySet<string>>(new Set());
  const activeViewer = useRef(viewerId);
  activeViewer.current = viewerId;

  const reload = useCallback(async () => {
    if (!viewerId) {
      setBlockedIds(new Set());
      return;
    }
    const ids = await loadBlockedIds(viewerId);
    if (activeViewer.current === viewerId) setBlockedIds(ids);
  }, [viewerId]);

  useEffect(() => {
    setBlockedIds(new Set());
    void reload();
  }, [reload]);

  const block = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await blockUser(viewerId, blockedId);
      if (ok && activeViewer.current === viewerId) {
        setBlockedIds((prev) => new Set(prev).add(blockedId));
      }
      return ok;
    },
    [viewerId],
  );

  const unblock = useCallback(
    async (blockedId: string): Promise<boolean> => {
      if (!viewerId) return false;
      const ok = await unblockUser(viewerId, blockedId);
      if (ok && activeViewer.current === viewerId) {
        setBlockedIds((prev) => {
          const next = new Set(prev);
          next.delete(blockedId);
          return next;
        });
      }
      return ok;
    },
    [viewerId],
  );

  return { blockedIds, block, unblock, reloadBlocked: reload };
}

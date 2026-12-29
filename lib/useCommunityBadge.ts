import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { setAppBadgePart } from '@/lib/appBadge';

// Community tab ke upar red badge: jitni nayi post aayi hain,
// utna number. Community kholte hi number saaf ho jata hai, phir
// uske baad ki post ginni jaati hain. Apni post kabhi nahi ginni.

const seenKey = (userId: string) => `community_last_seen:${userId}`;

// Community khula hai ya nahi, screen ke bahar rakha hai: badge
// wala hook Home par rehta hai jabki community dusri screen/tab
// me khulti hai. Khula ho to nayi post badge nahi badhayegi —
// user woh post dekh hi raha hai, seen time aage badhta rahega.
const communityOpenCounts = new Map<string, number>();

export function setCommunityOpen(
  userId: string | null | undefined,
  open: boolean,
): void {
  if (!userId) return;
  const next = (communityOpenCounts.get(userId) ?? 0) + (open ? 1 : -1);
  if (next <= 0) communityOpenCounts.delete(userId);
  else communityOpenCounts.set(userId, next);
}

export function isCommunityOpen(userId: string | null | undefined): boolean {
  return Boolean(userId) && (communityOpenCounts.get(userId as string) ?? 0) > 0;
}

export async function markCommunitySeen(userId: string | null | undefined) {
  if (!userId) return;
  // Community khul gayi: icon badge se community wala hissa saaf.
  setAppBadgePart('community', 0, userId);
  try {
    await AsyncStorage.setItem(seenKey(userId), new Date().toISOString());
  } catch {
    // Badge hi hai, fail ho to app nahi rukna chahiye.
  }
}

export function useCommunityBadge(userId: string | null | undefined) {
  // Count kis user ka hai woh saath rakho: user badalte hi purana
  // number apne aap 0 dikhega, effect mein reset nahi karna padega.
  const [entry, setEntry] = useState<{ userId: string; count: number } | null>(null);
  const count = userId && entry?.userId === userId ? entry.count : 0;
  const userRef = useRef(userId);
  useLayoutEffect(() => {
    userRef.current = userId;
  });

  // Generation guard: markSeen / nayi recount ke baad purani
  // recount ka der se aaya jawab badge wapas nahi badhayega.
  const generationRef = useRef(0);

  const recount = useCallback(async () => {
    const owner = userRef.current;
    if (!owner) return;
    const generation = ++generationRef.current;
    const stale = () =>
      generation !== generationRef.current || userRef.current !== owner;
    try {
      if (isCommunityOpen(owner)) {
        await markCommunitySeen(owner);
        if (!stale()) setEntry({ userId: owner, count: 0 });
        return;
      }
      let lastSeen = await AsyncStorage.getItem(seenKey(owner));
      if (stale()) return;
      if (!lastSeen) {
        // Pehli baar purani post badge me nahi ginni.
        await markCommunitySeen(owner);
        if (!stale()) setEntry({ userId: owner, count: 0 });
        return;
      }
      const { count: rows, error } = await supabase
        .from('community_post')
        .select('id', { count: 'exact', head: true })
        .gt('created_at', lastSeen)
        .neq('profile_id', owner);
      // Recount chalte-chalte community khul gaya ho to bhi
      // badge nahi badhega.
      if (!error && !stale() && !isCommunityOpen(owner)) {
        setEntry({ userId: owner, count: rows ?? 0 });
        // Icon badge ka community wala hissa bhi yahi ginti hai.
        setAppBadgePart('community', rows ?? 0, owner);
      }
    } catch {
      // Net band ho to purana number hi rehne do.
    }
  }, []);

  useEffect(() => {
    void recount();
    if (!userId) return;
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName(`community_badge_${userId}`))
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'community_post' },
          () => { void recount(); },
        )
        .on(
          'postgres_changes',
          { event: 'DELETE', schema: 'public', table: 'community_post' },
          () => { void recount(); },
        ),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        if (status === 'SUBSCRIBED') void recount();
      },
    );
    const timer = setInterval(() => { void recount(); }, 60_000);
    return () => {
      clearInterval(timer);
      stopRealtime();
    };
  }, [userId, recount]);

  const markSeen = useCallback(() => {
    generationRef.current += 1;
    const owner = userRef.current;
    setEntry(owner ? { userId: owner, count: 0 } : null);
    void markCommunitySeen(owner);
  }, []);

  return { communityBadge: count, markCommunitySeen: markSeen };
}


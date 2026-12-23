import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { uniqueChannelName } from '@/lib/realtimeChannel';

// Community tab ke upar red badge: jitni nayi post aayi hain,
// utna number. Community kholte hi number saaf ho jata hai, phir
// uske baad ki post ginni jaati hain. Apni post kabhi nahi ginni.

const seenKey = (userId: string) => `community_last_seen:${userId}`;

export async function markCommunitySeen(userId: string | null | undefined) {
  if (!userId) return;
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

  const recount = useCallback(async () => {
    const owner = userRef.current;
    if (!owner) return;
    try {
      let lastSeen = await AsyncStorage.getItem(seenKey(owner));
      if (!lastSeen) {
        // Pehli baar purani post badge me nahi ginni.
        await markCommunitySeen(owner);
        setEntry({ userId: owner, count: 0 });
        return;
      }
      const { count: rows, error } = await supabase
        .from('community_post')
        .select('id', { count: 'exact', head: true })
        .gt('created_at', lastSeen)
        .neq('profile_id', owner);
      if (!error && userRef.current === owner) {
        setEntry({ userId: owner, count: rows ?? 0 });
      }
    } catch {
      // Net band ho to purana number hi rehne do.
    }
  }, []);

  useEffect(() => {
    void recount();
    if (!userId) return;
    const channel = supabase
      .channel(uniqueChannelName(`community_badge_${userId}`))
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'community_post' },
        () => { void recount(); },
      )
      .subscribe();
    const timer = setInterval(() => { void recount(); }, 60_000);
    return () => {
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [userId, recount]);

  const markSeen = useCallback(() => {
    const owner = userRef.current;
    setEntry(owner ? { userId: owner, count: 0 } : null);
    void markCommunitySeen(owner);
  }, []);

  return { communityBadge: count, markCommunitySeen: markSeen };
}

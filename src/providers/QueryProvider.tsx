import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { PropsWithChildren, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';

const makeQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // Load fail ho to app khud dobara try karta hai, Retry
        // button kahin nahi dikhta (Varun, 22 Dec 2026). Try
        // bandhi hui hai: retry:true par hamesha fail hone wali
        // query (band server, galat data) hamesha ke liye network
        // aur battery khaati rehti thi. 2 retry ke baad query
        // error me settle hoti hai; screen par aane / internet
        // wapas aane par peeche phir try ho jata hai, spinner
        // kahin nahi dikhta (Varun, 24 Dec 2026).
        retry: 2,
        retryDelay: (attempt) => Math.min(250 * 2 ** attempt, 600),
        refetchOnReconnect: true,
        // Screen cache se turant khulti hai; stale hone par
        // background me fresh data aa jata hai, bina spinner.
        // Buffer kam (Varun, 29 Dec 2026): 1 minute par har screen
        // dobara network par jaati thi aur content badal-badal kar
        // buffer lagta tha. 5 minute cache, screen khulne par
        // dobara fetch nahi; realtime/internet wapas aane par
        // fresh ho jata hai.
        staleTime: 5 * 60_000,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        gcTime: 30 * 60_000,
      },
    },
  });

export default function QueryProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;

  // Give each signed-in identity a fresh query cache. Previously a global
  // QueryClient could display another account's cached profile/messages after
  // logout or account switching.
  const [cache, setCache] = useState(() => ({ userId, client: makeQueryClient() }));
  if (cache.userId !== userId) {
    setCache({ userId, client: makeQueryClient() });
  }
  const client = cache.client;

  // React Native has no window focus: tell React Query the app is
  // "focused" again when it returns to the foreground, so stale
  // screens refresh instead of showing old data.
  // Avatar/profile kisi dusre device se badle to database realtime
  // se is device ka profile cache turant fresh ho jata hai. Ek hi
  // subscription poori app ke liye hai (Varun, 29 Dec 2026).
  useEffect(() => {
    if (!userId) return;
    const refreshProfile = () => {
      void client.invalidateQueries({ queryKey: ['profile', userId] });
      void client.invalidateQueries({ queryKey: ['profiles'] });
    };
    return subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName(`own_profile_sync_${userId}`))
        .on('postgres_changes', {
          event: 'UPDATE', schema: 'public', table: 'profiles',
          filter: `id=eq.${userId}`,
        }, refreshProfile),
      (channel) => supabase.removeChannel(channel),
      (status) => { if (status === 'SUBSCRIBED') refreshProfile(); },
    );
  }, [client, userId]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => sub.remove();
  }, []);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

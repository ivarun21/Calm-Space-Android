import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { markPhoneLoggedOut, registerPhoneDevice } from '@/lib/phoneDevice';

// App usage time naapna: app khula aur saamne ho to har minute
// heartbeat server ko jaata hai, wahan din ke hisaab se judta hai.
// Support Team panel me is week ka total aur har user ka last
// used yahi se dikhta hai. Server wala hissa SQL file
// 20261222_app_usage_time.sql se lagega; tab tak heartbeat chup
// chaap fail hota rahega aur SQL lagte hi data bharne lagega.

const HEARTBEAT_MS = 30_000;
// Ek baar me isse zyada nahi bhejte, taaki ghadi badalne ya lambi
// neend ke baad galat bada time na jud jaye.
const MAX_SEND_SECONDS = 3600;

export function useAppUsageTracking(userId: string | null) {
  const prevUserId = useRef<string | null>(null);
  // Logout hote hi phone se account hat jaye (phone list me
  // hamesha rahega). User ko iska kuch pata nahi lagta.
  useEffect(() => {
    if (prevUserId.current && !userId) {
      void markPhoneLoggedOut();
    }
    prevUserId.current = userId;
  }, [userId]);
  const pendingSeconds = useRef(0);
  const lastTickAt = useRef<number | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    if (!userId) return;
    pendingSeconds.current = 0;
    // Login hote hi phone ki jaankari (naam, code, IP, account)
    // Support Team ki Phone Updates list me aa jaye.
    void registerPhoneDevice(true);
    lastTickAt.current = AppState.currentState === 'active' ? Date.now() : null;

    const collect = () => {
      if (lastTickAt.current == null) return;
      const now = Date.now();
      pendingSeconds.current += Math.max(0, Math.round((now - lastTickAt.current) / 1000));
      lastTickAt.current = now;
    };

    const flush = () => {
      collect();
      const seconds = Math.min(pendingSeconds.current, MAX_SEND_SECONDS);
      if (seconds < 1 || sending.current) return;
      sending.current = true;
      void (async () => {
        try {
          const { error } = await supabase.rpc('record_app_usage', { p_seconds: seconds });
          // Har heartbeat ke saath phone online bhi mark ho.
          void registerPhoneDevice();
          // Safal ho to bheja hua time hata do. Fail ho (SQL abhi
          // nahi lagi, ya net band hai) to time rakho, agle
          // heartbeat par phir koshish hogi.
          if (!error) pendingSeconds.current -= seconds;
        } catch {
          // Chup chaap: agle heartbeat par phir koshish hogi.
        } finally {
          sending.current = false;
        }
      })();
    };

    const timer = setInterval(() => { flush(); void registerPhoneDevice(); }, HEARTBEAT_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        lastTickAt.current = Date.now();
        void registerPhoneDevice();
      } else {
        // Peeche jaate hi ab tak ka time bhej do, last used sahi rahe.
        flush();
        lastTickAt.current = null;
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      flush();
      lastTickAt.current = null;
    };
  }, [userId]);
}

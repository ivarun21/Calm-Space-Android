import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import {
  isIntentionalSignOut, readSessionBackup, saveSessionBackup,
} from '@/lib/sessionBackup';

// Wajah (29 Dec 2026): profile save aur AuthProvider dono apni
// apni jagah purana backup session restore try karte the. Ek hi
// refresh token ek saath do jagah use ho, ya naye session ke
// hote purani backup copy pehle lag jaye, to sahi login par bhi
// "session has expired" aa jata tha. Ab poori app mein session
// taaza karne ka ek hi raasta hai aur ek samay par ek hi try
// chalti hai: pehle maujooda session refresh, backup sirf tab
// jab woh maujooda se alag ho, aur ek hi token dobara kabhi
// nahi. Koi user/data delete nahi hota.
const inFlight = new Map<string, Promise<Session | null>>();

const usable = (session: Session | null, userId?: string): session is Session =>
  !!session?.user?.id
  && (!userId || session.user.id === userId)
  && (!session.expires_at || session.expires_at * 1000 > Date.now() + 30_000);

async function ensureSessionOnce(userId?: string): Promise<Session | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabase.auth.getSession()
      .catch(() => ({ data: { session: null } }));
    const current = data.session;
    if (usable(current, userId)) return current;
    // Dusre account ka session chal raha ho to use kabhi
    // badlo mat, aur backup se purana account wapas mat lao.
    if (current && userId && current.user.id !== userId) return null;

    // Maujooda session hi sabse naya hai: pehle usi ko refresh
    // karo. Purani backup copy isse pehle lagana hi galti thi.
    if (current) {
      const refreshed = await supabase.auth.refreshSession()
        .catch(() => null);
      if (usable(refreshed?.data.session ?? null, userId)) {
        void saveSessionBackup(refreshed!.data.session!).catch(() => undefined);
        return refreshed!.data.session;
      }
    }

    if (!isIntentionalSignOut()) {
      const backup = await readSessionBackup().catch(() => null);
      if (backup && (!userId || backup.user.id === userId)
        && backup.refresh_token !== current?.refresh_token) {
        // setSession purane access token par khud refresh karta
        // hai; uske baad wahi refresh token dobara use karna
        // session ko hi kharab kar sakta hai, isliye ek hi try.
        const restored = await supabase.auth.setSession({
          access_token: backup.access_token,
          refresh_token: backup.refresh_token,
        }).catch(() => null);
        if (usable(restored?.data.session ?? null, userId)) {
          void saveSessionBackup(restored!.data.session!).catch(() => undefined);
          return restored!.data.session;
        }
      }
    }

    // Koi aur restore peeche chal raha ho to thoda ruk kar
    // taaza session dobara dekho, turant expired mat bolo.
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const { data: again } = await supabase.auth.getSession()
        .catch(() => ({ data: { session: null } }));
      if (usable(again.session, userId)) return again.session;
    }
  }
  return null;
}

/** Taaza session pakka karo; ek samay par ek hi restore try. */
export function ensureSession(userId?: string): Promise<Session | null> {
  const key = userId ?? '';
  let pending = inFlight.get(key) ?? inFlight.get('');
  if (!pending) {
    pending = ensureSessionOnce(userId)
      .finally(() => { inFlight.delete(key); });
    inFlight.set(key, pending);
  }
  return pending.then((session) =>
    usable(session, userId) ? session : null);
}

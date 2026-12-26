import { logger } from '@/lib/logger';
import { supabase } from "@/lib/supabase";
import { Session } from "@supabase/supabase-js";
import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { ensureDailyMoodReminder, registerForPushNotificationsAsync } from "@/lib/notificationService";
import { ACCOUNT_NOT_FOUND_NOTICE_KEY, ADMIN_BLOCKED_NOTICE_KEY, fetchAdminBlockedStatus } from "@/lib/adminUpdates";
import { isAccountNotFoundError } from "@/lib/userError";
import { subscribeWithResubscribe, uniqueChannelName } from "@/lib/realtimeChannel";
import { clearLocalAccountData } from "@/lib/sessionLogout";
import { runAppMaintenance } from "@/lib/appMaintenance";
import { isAdminAccountEmail } from "@/lib/adminAccount";

type AuthData = {
    session: Session | null;
    loading: boolean;
};
const AuthContext = createContext<AuthData>({
    session: null,
    loading: true,
});


export default function AuthProvider({ children }: PropsWithChildren) {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const sessionKeyRef = useRef<string | null>(null);

    // Supabase fires INITIAL_SESSION, getSession() and TOKEN_REFRESHED with
    // equivalent sessions. Replacing state for each one re-renders the whole
    // tree and makes the login screen blink, so keep the existing object
    // unless the user or access token actually changed.
    const applySession = (nextSession: Session | null) => {
        const key = nextSession ? `${nextSession.user.id}:${nextSession.access_token}` : null;
        if (key !== sessionKeyRef.current) {
            sessionKeyRef.current = key;
            setSession(nextSession);
        }
        setLoading(false);
    };

    useEffect(() => {
        let mounted = true;
        let authEventReceived = false;

        // Subscribe first: an earlier getSession() result must not overwrite a
        // newer SIGNED_IN / SIGNED_OUT / TOKEN_REFRESHED event.
        const { data: authListener } = supabase.auth.onAuthStateChange((event, nextSession) => {
            if (!mounted) return;
            // INITIAL_SESSION khaali aaye to woh pakka logout nahi
            // hai: save session abhi padha/refresh ho raha ho sakta
            // hai. Use logout maan lene se Admin khud logout dikhta
            // tha (Varun, 26 Dec 2026). Pakka jawab getSession dega.
            if (event === 'INITIAL_SESSION' && !nextSession && !authEventReceived) return;
            authEventReceived = true;
            applySession(nextSession);
        });

        void supabase.auth.getSession()
            .then(({ data, error }) => {
                if (!mounted || authEventReceived) return;
                if (error) logger.warn('Unable to restore auth session');
                applySession(data.session);
            })
            .catch(() => {
                if (mounted) logger.warn('Unable to restore auth session');
            })
            .finally(() => {
                // getSession pakka jawab de chuka hai (session ho ya
                // na ho), ab loading band karna surakshit hai.
                if (mounted && !authEventReceived) {
                    authEventReceived = true;
                    setLoading(false);
                }
            });

        // Session restore dheere ho (purana phone, token refresh
        // network par) to 2.5 second mein loading band karke login
        // par bhej dena khud-logout jaisa dikhta tha. Ab fallback
        // session dobara maangta hai, login par nahi bhejta; pakka
        // jawab aate hi loading band hoti hai.
        const loadingFallback = setTimeout(() => {
            if (!mounted || authEventReceived) return;
            void supabase.auth.getSession()
                .then(({ data }) => {
                    if (!mounted || authEventReceived) return;
                    authEventReceived = true;
                    applySession(data.session);
                })
                .catch(() => undefined);
        }, 2500);

        // Token refresh sirf app khula ho tab: background mein band,
        // wapas aate hi chalu, taaki pehli query purane token se na mare.
        if (AppState.currentState === 'active') {
            void supabase.auth.startAutoRefresh();
        }
        const appStateSub = AppState.addEventListener('change', (state) => {
            if (state === 'active') void supabase.auth.startAutoRefresh();
            else void supabase.auth.stopAutoRefresh();
        });

        return () => {
            mounted = false;
            clearTimeout(loadingFallback);
            appStateSub.remove();
            authListener.subscription.unsubscribe();
        };
    }, []);

    // Only register once when the signed-in user changes, not on every
    // TOKEN_REFRESHED or repeated auth callback.
    useEffect(() => {
        if (session?.user.id) {
            void registerForPushNotificationsAsync(session.user.id).catch(() => undefined);
            // Mood reminder pehle se schedule ho jaye, app band ho
            // tab bhi slot par notification aaye.
            void ensureDailyMoodReminder(session.user.id).catch(() => undefined);
            // Cache khud limit mein rahe (chat/screen/image), din
            // mein ek baar, peeche se — startup slow nahi hota.
            void runAppMaintenance(session.user.id).catch(() => false);
        }
    }, [session?.user.id]);

    // Admin block: chalu session mein block lage to turant bahar.
    // Jaanch session aate hi, profile badalte hi (realtime), aur
    // har 3 minute mein (slow fallback) — realtime band ho tab
    // bhi pakda jaye; realtime chalu ho to block turant lagta hai.
    // Database taraf session pehle hi khatm ho chuka hota hai; ye
    // app taraf ki pakki jaanch hai. Admin account kabhi block
    // nahi hota, isliye use jaanch se bahar rakha hai.
    const sessionUserId = session?.user.id ?? null;
    const sessionEmail = session?.user.email?.toLowerCase() ?? null;
    useEffect(() => {
        if (!sessionUserId || isAdminAccountEmail(sessionEmail)) return;
        let active = true;
        let signingOut = false;
        const checkBlocked = async () => {
            if (!active || signingOut) return;
            // Account database/admin se delete ho gaya ho to app
            // andar atka na rahe: saaf notice ke saath login page.
            // Sirf pakka delete wala jawab hi bahar nikalega,
            // network fail par kuch nahi hoga.
            const { error: userError } = await supabase.auth.getUser()
                .catch((err: unknown) => ({ error: err }));
            if (!active || signingOut) return;
            if (isAccountNotFoundError(userError)) {
                signingOut = true;
                try {
                    await AsyncStorage.setItem(ACCOUNT_NOT_FOUND_NOTICE_KEY, '1');
                } catch {
                    // Notice na save ho to bhi logout nahi rukega.
                }
                await clearLocalAccountData(sessionUserId).catch(() => undefined);
                await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
                return;
            }
            const blocked = await fetchAdminBlockedStatus(sessionUserId);
            if (!active || !blocked || signingOut) return;
            signingOut = true;
            try {
                await AsyncStorage.setItem(ADMIN_BLOCKED_NOTICE_KEY, '1');
            } catch {
                // Notice na save ho to bhi logout rukna nahi chahiye.
            }
            await clearLocalAccountData(sessionUserId).catch(() => undefined);
            await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        };
        void checkBlocked();
        const timer = setInterval(() => { void checkBlocked(); }, 180_000);
        const stopRealtime = subscribeWithResubscribe(
            () => supabase
            .channel(uniqueChannelName(`admin_block_watch_${sessionUserId}`))
            .on('postgres_changes', {
                event: 'UPDATE', schema: 'public', table: 'profiles',
                filter: `id=eq.${sessionUserId}`,
            }, () => { void checkBlocked(); })
            .on('postgres_changes', {
                // DELETE par filter nahi: purani row se filter
                // match na ho to database "invalid column for
                // filter id" deta hai. Check waise bhi apna hai.
                event: 'DELETE', schema: 'public', table: 'profiles',
            }, (payload) => {
                const oldId = (payload.old as { id?: string } | null)?.id;
                if (!oldId || oldId === sessionUserId) void checkBlocked();
            }),
            (channel) => supabase.removeChannel(channel),
            (status) => {
                // Socket toot ke jude to beech ka block change pakdo.
                if (status === 'SUBSCRIBED') void checkBlocked();
            },
        );
        return () => {
            active = false;
            clearInterval(timer);
            stopRealtime();
        };
    }, [sessionUserId, sessionEmail]);

    // Value memo: har render par naya object banta tha, isliye
    // useAuth wali har screen bina wajah dobara render hoti thi.
    const value = useMemo(() => ({ session, loading }), [session, loading]);
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

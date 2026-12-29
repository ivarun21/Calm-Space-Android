import { logger } from '@/lib/logger';
import { supabase } from "@/lib/supabase";
import { Session } from "@supabase/supabase-js";
import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { cancelDailyMoodReminder, ensureDailyMoodReminder, ensureMotivationalQuoteSchedule, registerForPushNotificationsAsync } from "@/lib/notificationService";
import { ACCOUNT_NOT_FOUND_NOTICE_KEY, ADMIN_BLOCKED_NOTICE_KEY, fetchAdminBlockedStatus } from "@/lib/adminUpdates";
import { isAccountNotFoundError } from "@/lib/userError";
import { subscribeWithResubscribe, uniqueChannelName } from "@/lib/realtimeChannel";
import { clearLocalAccountData, isLogoutInFlight } from "@/lib/sessionLogout";
import {
    beginIntentionalSignOut, isIntentionalSignOut,
    readSessionBackup, saveSessionBackup,
} from "@/lib/sessionBackup";
import { runAppMaintenance } from "@/lib/appMaintenance";
import { isAdminAccountEmail } from "@/lib/adminAccount";
import { withNetworkTimeout } from "@/lib/networkTimeout";

type AuthData = {
    session: Session | null;
    loading: boolean;
    // Session check time par pakka jawab na de to true: loader
    // hamesha nahi ghoomega, Try again wala saaf rasta dikhega.
    // Ye logout nahi hai: khaali/der wala jawab session khatm
    // nahi maanta, pakka jawab aate hi ye band ho jata hai.
    sessionCheckFailed: boolean;
    retrySessionCheck: () => void;
};
const AuthContext = createContext<AuthData>({
    session: null,
    loading: true,
    sessionCheckFailed: false,
    retrySessionCheck: () => undefined,
});


export default function AuthProvider({ children }: PropsWithChildren) {
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
    const [sessionRetryNonce, setSessionRetryNonce] = useState(0);
    const sessionKeyRef = useRef<string | null>(null);
    const lastSessionRef = useRef<Session | null>(null);
    const restoreInFlightRef = useRef(false);

    // Supabase fires INITIAL_SESSION, getSession() and TOKEN_REFRESHED with
    // equivalent sessions. Replacing state for each one re-renders the whole
    // tree and makes the login screen blink, so keep the existing object
    // unless the user or access token actually changed.
    // Khaali session aana logout nahi hai (Varun, 29 Dec 2026):
    // refresh fail, net band ya dusre phone ka login is phone ko
    // bahar nahi nikalega. Sirf jaan-boojh kar sign-out (Logout
    // button, blocked/deleted, recovery band) asal logout hai.
    // Baaki haalat mein aakhri session rakho aur backup se
    // refresh dobara try karte raho; net wapas aate hi session
    // khud taaza ho jayega, user ko dobara login nahi karna.
    const restoreSession = () => {
        if (restoreInFlightRef.current) return;
        restoreInFlightRef.current = true;
        void (async () => {
            try {
                for (let attempt = 0; attempt < 6; attempt++) {
                    if (isIntentionalSignOut() || isLogoutInFlight()) return;
                    const backup = lastSessionRef.current ?? await readSessionBackup();
                    if (!backup) return;
                    const { data, error } = await supabase.auth.setSession({
                        access_token: backup.access_token,
                        refresh_token: backup.refresh_token,
                    }).catch(() => ({ data: { session: null }, error: new Error('restore') }));
                    if (!error && data.session) {
                        applySession(data.session);
                        return;
                    }
                    await new Promise((resolve) =>
                        setTimeout(resolve, Math.min(2000 * 2 ** attempt, 30000)));
                }
            } finally {
                restoreInFlightRef.current = false;
            }
        })();
    };

    const applySession = (nextSession: Session | null) => {
        if (nextSession) {
            lastSessionRef.current = nextSession;
            void saveSessionBackup(nextSession).catch(() => undefined);
        } else if (
            lastSessionRef.current
            && !isIntentionalSignOut()
            && !isLogoutInFlight()
        ) {
            // Auto-logout band: purana session hi rakho, login
            // par mat bhejo, peeche refresh try karo.
            setLoading(false);
            setSessionCheckFailed(false);
            restoreSession();
            return;
        } else {
            lastSessionRef.current = null;
        }
        const key = nextSession ? `${nextSession.user.id}:${nextSession.access_token}` : null;
        if (key !== sessionKeyRef.current) {
            sessionKeyRef.current = key;
            setSession(nextSession);
        }
        setLoading(false);
        setSessionCheckFailed(false);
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

        // Bandha intezaar: getSession atak jaye to loading hamesha
        // nahi ghoomega. Time khatm hona logout nahi hai: session
        // khaali maan kar login par nahi bhejte, sirf Try again
        // wala rasta dikhta hai aur pakka jawab (auth event ya
        // retry) aate hi app wahi se aage badhta hai.
        // App khulte hi session khaali mile par backup copy ho to
        // woh logout nahi hai: backup wala session lagao aur
        // refresh peeche try karo. Backup bhi na ho tabhi login.
        const applyOrBackup = async (found: Session | null) => {
            if (found || isIntentionalSignOut()) {
                applySession(found);
                return;
            }
            const backup = await readSessionBackup().catch(() => null);
            if (!mounted) return;
            if (backup) {
                applySession(backup);
                restoreSession();
            } else {
                applySession(null);
            }
        };

        void withNetworkTimeout(
            supabase.auth.getSession(), 10_000, 'Session check',
        )
            .then(({ data, error }) => {
                if (!mounted || authEventReceived) return;
                if (error) logger.warn('Unable to restore auth session');
                authEventReceived = true;
                void applyOrBackup(data.session);
            })
            .catch(() => {
                if (mounted && !authEventReceived) {
                    logger.warn('Unable to restore auth session');
                    setSessionCheckFailed(true);
                }
            });

        // Session restore dheere ho (purana phone, token refresh
        // network par) to 2.5 second mein loading band karke login
        // par bhej dena khud-logout jaisa dikhta tha. Ab fallback
        // session dobara maangta hai, login par nahi bhejta; pakka
        // jawab aate hi loading band hoti hai.
        const loadingFallback = setTimeout(() => {
            if (!mounted || authEventReceived) return;
            void withNetworkTimeout(
                supabase.auth.getSession(), 10_000, 'Session check',
            )
                .then(({ data }) => {
                    if (!mounted || authEventReceived) return;
                    authEventReceived = true;
                    void applyOrBackup(data.session);
                })
                .catch(() => {
                    if (mounted && !authEventReceived) {
                        setSessionCheckFailed(true);
                    }
                });
        }, 2500);

        // Token refresh sirf app khula ho tab: background mein band,
        // wapas aate hi chalu, taaki pehli query purane token se na mare.
        if (AppState.currentState === 'active') {
            void supabase.auth.startAutoRefresh();
        }
        const appStateSub = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                void supabase.auth.startAutoRefresh();
                // Token pehli baar save na hua ho (net/permission/
                // Firebase der) to har wapas-aane par phir koshish
                // karo, warna band-app notification kabhi nahi aayega.
                void supabase.auth.getSession().then(({ data }) => {
                    const uid = data.session?.user.id;
                    if (uid) void registerForPushNotificationsAsync(uid).catch(() => undefined);
                    // Wapas aane par session khaali mile to logout
                    // nahi: backup se wapas lagao.
                    else if (lastSessionRef.current && !isIntentionalSignOut()) restoreSession();
                }).catch(() => undefined);
            } else void supabase.auth.stopAutoRefresh();
        });

        return () => {
            mounted = false;
            clearTimeout(loadingFallback);
            appStateSub.remove();
            authListener.subscription.unsubscribe();
        };
    }, [sessionRetryNonce]);

    // Only register once when the signed-in user changes, not on every
    // TOKEN_REFRESHED or repeated auth callback.
    useEffect(() => {
        if (session?.user.id) {
            void registerForPushNotificationsAsync(session.user.id).catch(() => undefined);
            // Mood reminder pehle se schedule ho jaye, app band ho
            // tab bhi slot par notification aaye. Admin ki mood
            // entry nahi hoti (Varun, 29 Dec 2026), isliye Admin
            // account par purane reminder cancel hote hain.
            void (isAdminAccountEmail(session.user.email)
                ? cancelDailyMoodReminder(session.user.id)
                : ensureDailyMoodReminder(session.user.id)).catch(() => undefined);
            // Motivational quotes sab roles ke liye (Student/Peer/
            // Expert/Admin): session aate hi schedule pakka karo,
            // app band ho tab bhi slot par notification aayega.
            void ensureMotivationalQuoteSchedule(session.user.id).catch(() => undefined);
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
                beginIntentionalSignOut();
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
            beginIntentionalSignOut();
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
    const retrySessionCheck = () => {
        setSessionCheckFailed(false);
        setLoading(true);
        setSessionRetryNonce((nonce) => nonce + 1);
    };
    const value = useMemo(
        () => ({ session, loading, sessionCheckFailed, retrySessionCheck }),
        // retrySessionCheck har render naya banta hai; asal badlav
        // upar wale teen state se hi aata hai.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [session, loading, sessionCheckFailed, sessionRetryNonce],
    );
    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

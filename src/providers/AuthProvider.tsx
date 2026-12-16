import { logger } from '@/lib/logger';
import { supabase } from "@/lib/supabase";
import { Session } from "@supabase/supabase-js";
import { createContext, PropsWithChildren, useContext, useEffect, useRef, useState } from "react";
import { registerForPushNotificationsAsync } from "@/lib/notificationService";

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
        const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            if (!mounted) return;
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
                if (mounted && !authEventReceived) setLoading(false);
            });

        return () => {
            mounted = false;
            authListener.subscription.unsubscribe();
        };
    }, []);

    // Only register once when the signed-in user changes, not on every
    // TOKEN_REFRESHED or repeated auth callback.
    useEffect(() => {
        if (session?.user.id) {
            void registerForPushNotificationsAsync(session.user.id).catch(() => undefined);
        }
    }, [session?.user.id]);

    return <AuthContext.Provider value={{ session, loading }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

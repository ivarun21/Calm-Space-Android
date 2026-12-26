import { useRouter } from "expo-router";
import { ScreenHeader } from '@/components/ScreenHeader';
import { Colors } from '@/constants/Colors';
import { StyleSheet, Text, TouchableOpacity, View} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { AppIcon } from '@/components/AppIcon';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { useAuth } from "@/providers/AuthProvider";
import { useProfile } from "@/api/Profile";
import { useEffect, useState } from "react";
import { ensureAutoSlots } from "@/lib/autoSchedule";
import { PanelTabBar } from '@/components/PanelTabBar';
import { topSafePadding } from '@/lib/topSafePadding';

// embedded: Student Home ke Peer tab ke andar chalta hai, wahan
// Home ki apni tab bar pehle se hai — dusri bar upar chipak jaati
// thi aur uske tab dabane par Home ki dusri copy banti thi.
const PeerScreen = ({ embedded = false }: { embedded?: boolean } = {}) => {
    const router = useRouter();
    const {session } = useAuth();
    const {data: profile} = useProfile(session?.user.id);
    const isPeer = profile?.type === 'PEER';

    // Peer-only screen: a non-peer who reaches this route directly
    // goes back to the student home instead of seeing peer tools.
    // profile is undefined while loading, so wait for a real answer.
    useEffect(() => {
        if (!embedded && session?.user.id && profile !== undefined && !isPeer) {
            router.dismissTo('/student/student-home' as never);
        }
    }, [embedded, session?.user.id, profile, isPeer, router]);

    // Peer slots for the next 30 days appear automatically.
    useEffect(() => { if (isPeer) void ensureAutoSlots(profile); }, [profile, isPeer]);

    const [waited, setWaited] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setWaited(true), 8000);
        return () => clearTimeout(timer);
    }, []);
    if (!isPeer) {
        return (
            <View style={[styles.container, { alignItems: 'center', justifyContent: 'center', padding: 24 }]}>
                {waited ? (
                    <Text style={styles.subText}>We could not load your Peer section. Please check your connection.</Text>
                ) : (
                    null
                )}
                {waited && (
                    <TouchableOpacity onPress={() => router.dismissTo('/student/student-home' as never)}
                        accessibilityRole="button" accessibilityLabel="Go to Home"
                        style={{ backgroundColor: '#5B4BC4', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 25, minHeight: 44, justifyContent: 'center', marginTop: 16 }}>
                        <Text style={{ color: '#FFFFFF', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Go to Home</Text>
                    </TouchableOpacity>
                )}
            </View>
        );
    }
    
    const handleSchedule = () => {
        router.push(profile?.registration_number ? `/student/peer-schedule?registration=${profile.registration_number}` : '/student/peer-schedule');
    };

    const handleMyClients = () => {
        router.push(`/student/peer-clients`);
    };

    return (
      <>
        <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={[styles.container, !embedded && { paddingTop: topSafePadding(50) }]}>
            <ScreenHeader style={{ marginHorizontal: -18, marginTop: embedded ? -20 : -topSafePadding(50), marginBottom: 18 }}>
            <View style={styles.header}>
                <View style={styles.dateRow}>
                    <Ionicons name="moon" size={16} color="#6E6A85" />
                    <Text style={[styles.dateText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
                </View>
                <Text style={[styles.welcomeText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Welcome{profile?.name ? `, ${profile.name}` : ''}!</Text>
                <Text style={[styles.subText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Peer Listener Dashboard</Text>
            </View>
            </ScreenHeader>

            {/* Buttons Container */}
            <View style={styles.buttonContainer}>
                {/* Schedule Button */}
                <TouchableOpacity 
                    style={styles.button}
                    onPress={handleSchedule}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Schedule"
                >
                    <View style={styles.iconContainer}>
                        <AppIcon name="calendar" size={52} />
                    </View>
                    <Text style={[styles.buttonTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Schedule</Text>
                    <Text style={styles.buttonDescription}>
                        Manage your availability and appointments
                    </Text>
                </TouchableOpacity>

                {/* My Clients Button */}
                <TouchableOpacity 
                    style={[styles.button, { backgroundColor: '#FBDCE6' }]}
                    onPress={handleMyClients}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="My Clients"
                >
                    <View style={styles.iconContainer}>
                        <AppIcon name="community" size={52} />
                    </View>
                    <Text style={[styles.buttonTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>My Clients</Text>
                    <Text style={styles.buttonDescription}>
                        View and manage your client sessions
                    </Text>
                </TouchableOpacity>
            </View>

            {/* Info Section */}
            <View style={styles.infoSection}>
                <Text style={styles.infoText}>
                    As a peer listener, you can help fellow students by providing support and guidance.
                </Text>
            </View>
        </LinearGradient>
        {/* Fixed tab bar, baaki tab screens jaisa hi — dead-end nahi.
            Home ke andar embedded ho to Home ki bar hi kaafi hai. */}
        {!embedded && (
          <PanelTabBar panel="student" active="peer" isPeer registration={profile?.registration_number ? String(profile.registration_number) : undefined} />
        )}
      </>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        width: '100%',
        maxWidth: 560,
        alignSelf: 'center',
        backgroundColor: 'transparent',
        paddingHorizontal: 18,
        paddingTop: 20,
        paddingBottom: GLASS_TAB_BAR_SPACE,
    },
    header: {
        marginBottom: 0,
        alignItems: 'flex-start',
    },
    dateRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 10,
    },
    dateText: {
        color: '#4B4560',
        fontSize: 14,
        fontWeight: '600',
    },
    welcomeText: {
        fontSize: 28,
        fontWeight: '800',
        color: '#171233',
        marginBottom: 6,
    },
    subText: {
        fontSize: 15,
        color: '#4B4560',
    },
    // Two small cards side by side, same look as the home buttons.
    buttonContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 12,
    },
    button: {
        flex: 1,
        maxWidth: 170,
        minHeight: 132,
        backgroundColor: '#EFE9FB',
        borderRadius: 28,
        paddingVertical: 14,
        paddingHorizontal: 10,
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#8B7AC8',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 12,
        elevation: 4,
        borderWidth: 1,
        borderColor: '#D9CFF5',
    },
    iconContainer: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#F7F0FE',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 8,
    },
    icon: {
        width: 46,
        height: 46,
        resizeMode: 'contain',
    },
    buttonTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: '#171233',
        marginBottom: 4,
        textAlign: 'center',
    },
    buttonDescription: {
        fontSize: 12,
        color: '#4B4560',
        textAlign: 'center',
        lineHeight: 16,
    },
    infoSection: {
        backgroundColor: '#FBDCE6',
        borderRadius: 24,
        padding: 16,
        marginTop: 16,
        marginBottom: 16,
    },
    infoText: {
        fontSize: 13,
        color: '#171233',
        textAlign: 'center',
        lineHeight: 18,
    },
});

export default PeerScreen;

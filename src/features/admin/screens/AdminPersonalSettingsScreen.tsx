import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { BlockedUsersSection } from '@/components/settings/BlockedUsersSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { ProfileProgressRing } from '@/components/settings/ProfileProgressRing';
import { profileCompletionPercent } from '@/lib/profileCompletion';
import { profilePics } from '@/constants/ProfilePhotos';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Personal Settings page: profile, account, password sab yahin.
// Header ke corner mein chhoti DP bhi hai.
export default function AdminPersonalSettings() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const adminId = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile, session?.user.email)
    ? session!.user.id : null;

  if (!adminId) {
    return (
      <View style={[styles.container, { justifyContent: 'center', padding: 24 }]}>
        <Text style={{ textAlign: 'center', color: '#171233' }}>
          {session?.user.id && checkingAdmin ? '' : 'Support Team access required.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient
        colors={['#E7E4FB', '#FBDCE6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={22} color="#171233" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Ionicons name="person-outline" size={28} color="#5B4BC4" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit>Personal Settings</Text>
          </View>
          {!!adminProfile ? (
            <Image
              source={profilePics[adminProfile.profile_picture_index ?? 0] ?? profilePics[0]}
              style={styles.cornerDp}
              accessibilityLabel="Profile photo"
            />
          ) : <View style={{ width: 44 }} />}
        </View>
      </LinearGradient>

      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: keyboardInset }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          removeClippedSubviews={false}
          style={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.section}>
            {!!adminProfile && (
              <View style={{ alignItems: 'center', marginVertical: 16 }}>
                <ProfileProgressRing percent={profileCompletionPercent(adminProfile)}>
                  <Image
                    source={profilePics[adminProfile.profile_picture_index ?? 0] ?? profilePics[0]}
                    style={{ width: '100%', height: '100%', borderRadius: 65 }}
                    accessibilityLabel="Profile photo"
                  />
                </ProfileProgressRing>
                {!!adminProfile.name && (
                  <Text style={{ color: '#171233', fontWeight: '700', fontSize: 16, marginTop: 10 }} numberOfLines={1}>
                    {adminProfile.name}
                  </Text>
                )}
              </View>
            )}
            <AccountSettingsSection
              profile={adminProfile?.id === adminId ? adminProfile : null}
              userId={adminId} hideHelpSos />
            <MfaSettingsSection />
            <PasskeySettingsSection />
            <TouchableOpacity
              style={styles.rowButton}
              onPress={() => { router.push('/admin/change-password'); }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Change Password"
            >
              <View style={styles.rowContent}>
                <View style={styles.rowIconContainer}>
                  <Ionicons name="key-outline" size={24} color="#171233" />
                </View>
                <View style={styles.rowTextContainer}>
                  <Text style={styles.rowText} numberOfLines={1}>Change Password</Text>
                  <Text style={styles.rowSubtext} numberOfLines={2}>Change your account password</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
              </View>
            </TouchableOpacity>
            <BlockedUsersSection userId={adminId} />
          </View>
          <View style={{ height: GLASS_TAB_BAR_SPACE }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <PanelTabBar panel="admin" active="settings" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0E7FA' },
  header: {
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  headerContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center', justifyContent: 'center',
  },
  cornerDp: {
    width: 44, height: 44, borderRadius: 22,
    borderWidth: 2, borderColor: '#FFFFFF',
  },
  headerTitleContainer: {
    flex: 1, minWidth: 0, justifyContent: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8,
  },
  headerTitle: { flexShrink: 1, fontSize: 28, fontWeight: 'bold', color: '#171233' },
  content: { flex: 1 },
  section: { paddingHorizontal: 20, marginTop: 24 },
  rowButton: {
    minHeight: 44, backgroundColor: '#F7F0FE', borderRadius: 24, overflow: 'hidden',
    shadowColor: '#8B7AC8', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05, shadowRadius: 8, elevation: 2, marginBottom: 16,
  },
  rowContent: { flexDirection: 'row', alignItems: 'center', padding: 16 },
  rowIconContainer: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: '#FBDCE6',
    alignItems: 'center', justifyContent: 'center', marginRight: 16,
  },
  rowTextContainer: { flex: 1, minWidth: 0 },
  rowText: { fontSize: 16, fontWeight: '600', color: '#171233', marginBottom: 2 },
  rowSubtext: { fontSize: 13, color: '#4B4560' },
});

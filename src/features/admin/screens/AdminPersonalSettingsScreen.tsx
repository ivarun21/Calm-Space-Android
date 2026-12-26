import { topSafePadding } from '@/lib/topSafePadding';
import { useRouter } from 'expo-router';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { PanelTabBar } from '@/components/PanelTabBar';
import { BackButton } from '@/components/BackButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { ProfileProgressRing } from '@/components/settings/ProfileProgressRing';
import { profileCompletionPercent } from '@/lib/profileCompletion';
import { profilePics } from '@/constants/ProfilePhotos';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Personal Settings page: profile aur account yahin.
// Passkey aur Blocked Users main Settings par hain; Admin mein
// Authenticator setup nahi hai (Varun, 26 Dec 2026).
// Header corner par DP nahi hai, main DP neeche already hai.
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
      <ScreenHeader title="Personal Settings" icon="person-outline" left={<BackButton onPress={() => router.back()} accessibilityLabel="Go back" />} />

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
                  <Text style={{ color: '#171233', fontWeight: '700', fontSize: 16, marginTop: 10 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                    {adminProfile.name}
                  </Text>
                )}
              </View>
            )}
            <AccountSettingsSection
              profile={adminProfile?.id === adminId ? adminProfile : null}
              userId={adminId} hideHelpSos lockedDetails hideRoleSwitch />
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
  headerTitleContainer: {
    flex: 1, minWidth: 0, justifyContent: 'center',
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8,
  },
  headerTitle: { flexShrink: 1, fontSize: 28, fontWeight: 'bold', color: '#171233' },
  content: { flex: 1 },
  section: { paddingHorizontal: 20, marginTop: 24 },
});

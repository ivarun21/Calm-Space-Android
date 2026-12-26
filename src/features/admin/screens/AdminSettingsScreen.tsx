import { topSafePadding } from '@/lib/topSafePadding';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signOutCurrentSession } from '@/lib/sessionLogout';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, Text, TouchableOpacity, View, StyleSheet, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { isVerifiedAdminAccount } from '@/lib/adminAccountSafety';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { profilePics } from '@/constants/ProfilePhotos';
import { BlockedUsersSection } from '@/components/settings/BlockedUsersSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { AppVersionFooter } from '@/components/settings/AppVersionFooter';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';



// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function AdminSetting() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const { session } = useAuth();
  const { data: adminProfile, isLoading: checkingAdmin } = useProfile(session?.user.id);
  const adminId = isVerifiedAdminAccount(session?.user.id, session?.user.id, adminProfile, session?.user.email)
    ? session!.user.id : null;
  const [loggingOut, setLoggingOut] = useState(false);
  const handleLogout = async () => {
    if (loggingOut) return;
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            setLoggingOut(true);
            try {
              const status = await signOutCurrentSession();
              try {
                await AsyncStorage.removeItem('adminUser');
              } catch {
                // Authentication already signed out. Local legacy cache cleanup
                // failure should not be misreported as a failed logout.
              }
              void status;
              router.replace('/');
            } catch {
              // Keep the current screen rather than treating an error as logout.
              Alert.alert('Error', 'Logout could not be completed. Please try again.');
            } finally {
              setLoggingOut(false);
            }
          }
        }
      ]
    );
  };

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
      
      {/* Header with Gradient */}
      <LinearGradient
        colors={['#E7E4FB', '#FBDCE6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <View style={styles.headerContent}>
          <View style={{ width: 44 }} />
          
          <View style={styles.headerTitleContainer}>
            <Ionicons name="settings-outline" size={28} color="#5B4BC4" />
            <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Settings</Text>
          </View>
          
          <View style={{ width: 44 }} />
        </View>
      </LinearGradient>

      <KeyboardAvoidingView
        style={{ flex: 1, paddingBottom: keyboardInset }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView removeClippedSubviews={false}
        style={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Personal Settings ek button mein: andar uska apna page,
            button ke aage chhoti DP. */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() => router.push('/admin/personal-settings' as never)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Personal Settings"
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="person-outline" size={24} color="#171233" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Personal Settings</Text>
                <Text style={styles.logoutSubtext}>
                  {adminProfile?.name ? adminProfile.name : 'Profile, password and account'}
                </Text>
              </View>
              {!!adminProfile && (
                <Image
                  source={profilePics[adminProfile.profile_picture_index ?? 0] ?? profilePics[0]}
                  style={styles.buttonDp}
                  accessibilityLabel="Profile photo"
                />
              )}
              <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
            </View>
          </TouchableOpacity>
        </View>

        {/* Authenticator se Blocked Users tak Personal Settings se
            bahar, main Settings par waise hi. */}
        <View style={styles.section}>
          <MfaSettingsSection />
          <PasskeySettingsSection />
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() => { router.push('/admin/change-password'); }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Change Password"
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="key-outline" size={24} color="#171233" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change Password</Text>
                <Text style={styles.logoutSubtext}>Change your account password</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
            </View>
          </TouchableOpacity>
          <BlockedUsersSection userId={adminId} />
        </View>

        {/* App Settings button: andar App Update Settings aur
            Data Cleanup button, Data Cleanup ka apna page hai. */}
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() => router.push('/admin/app-settings' as never)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="App Settings"
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="apps-outline" size={24} color="#171233" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>App Settings</Text>
                <Text style={styles.logoutSubtext}>App update and data cleanup</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <TouchableOpacity
            style={[styles.logoutButton, loggingOut && { opacity: 0.6 }]}
            onPress={handleLogout}
            activeOpacity={0.8}
            disabled={loggingOut}
            accessibilityRole="button"
            accessibilityLabel="Logout"
            accessibilityState={{ disabled: loggingOut, busy: loggingOut }}
          >
            <View style={styles.logoutContent}>
              <View style={styles.logoutIconContainer}>
                <Ionicons name="log-out-outline" size={24} color="#D64570" />
              </View>
              <View style={styles.logoutTextContainer}>
                <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{loggingOut ? 'Logging out...' : 'Logout'}</Text>
                <Text style={styles.logoutSubtext}>Log out of your account</Text>
              </View>
            </View>
          </TouchableOpacity>
        </View>

        <AppVersionFooter />
        <View style={{ height: GLASS_TAB_BAR_SPACE }} />
      </ScrollView>
      </KeyboardAvoidingView>

      <PanelTabBar panel="admin" active="settings" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0E7FA',
  },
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
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 8,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: 28,
    fontWeight: 'bold',
    color: '#171233',
  },
  content: {
    flex: 1,
  },
  section: {
    paddingHorizontal: 20,
    marginTop: 24,
  },
  buttonDp: {
    width: 40, height: 40, borderRadius: 20, marginRight: 8,
  },
  logoutButton: {
    minHeight: 44,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    marginBottom: 16,
  },
  logoutContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  logoutIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FBDCE6',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  logoutTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  logoutText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 2,
  },
  logoutSubtext: {
    fontSize: 13,
    color: '#4B4560',
  },
});

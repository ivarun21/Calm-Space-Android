import { topSafePadding } from '@/lib/topSafePadding';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { friendlyErrorMessage } from '@/lib/userError';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { profilePics } from '@/constants/ProfilePhotos';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile, useUpdateProfilePicture, useDeleteAccount } from '@/api/Profile';
import { legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { clearLocalAccountData } from '@/lib/sessionLogout';
import { handleLogout } from '@/api/OtherMethods';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { BlockedUsersSection } from '@/components/settings/BlockedUsersSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { DeleteAccountGate } from '@/components/settings/DeleteAccountGate';
import { ProfilePhotoChooser } from '@/components/settings/ProfilePhotoChooser';
import { ProfileProgressRing } from '@/components/settings/ProfileProgressRing';
import { profileCompletionPercent } from '@/lib/profileCompletion';
import { exportMyData } from '@/lib/dataExport';
import { isValidProfilePhotoIndex, profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { facultyLabel } from '@/constants/courses';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

export default function ExpertSetting() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  // Settings states
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const photoSaveInFlight = useRef(false);
  const [fadeAnim] = useState(() => new Animated.Value(1));

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  useLayoutEffect(() => { currentUserRef.current = currentUserId; }, [currentUserId]);
  const { data: profile, refetch: refetchProfile, isRefetching } = useProfile(currentUserId);
  const updateProfilePicture = useUpdateProfilePicture();
  const deleteAccount = useDeleteAccount();
  const deletionInFlight = useRef(false);
  const [deleteGateVisible, setDeleteGateVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;

  // Account deletion (Play compliance): same flow as student settings.
  const performDeleteAccount = async () => {
            if (deletionInFlight.current || !session?.user.id) return;
            deletionInFlight.current = true;
            const deletedUserId = session.user.id;
            const legacyReg = profile?.id === deletedUserId && profile.registration_number != null
              ? String(profile.registration_number) : null;
            let signOutFailed = false;
            try {
              const result = await deleteAccount.mutateAsync(deletedUserId);
              signOutFailed = result.signOutFailed;
            } catch (deletionError) {
              logger.error('Account deletion was not completed');
              Alert.alert('Deletion failed', friendlyErrorMessage(deletionError, 'Your account could not be deleted. Please check your connection and try again.'));
              deletionInFlight.current = false;
              return;
            }
            // The account is deleted; remove every local trace (same
            // key set as student settings) before reporting success.
            // Cleanup failure must not be reported as failed deletion.
            try {
              await clearLocalAccountData(
                deletedUserId,
                legacyReg ? [legacyToolkitGratitudeKey(legacyReg)] : [],
              );
            } catch {
              logger.error('Local cleanup after account deletion was not completed');
            } finally {
              deletionInFlight.current = false;
            }
            Alert.alert(
              'Account deleted',
              signOutFailed
                ? 'Your account and associated data have been deleted. Local sign-out could not be confirmed; please restart the app.'
                : 'Your account and associated data have been deleted.',
              [{ text: 'OK', onPress: () => router.replace('/') }],
            );
  };

  const handleDeleteAccount = () => {
    if (deletionInFlight.current || !session?.user.id) return;
    setDeleteGateVisible(true);
  };

  // Never display or import an avatar stored under a previous account.
  const profileId = profile?.id;
  const profilePicIndex = profile?.profile_picture_index;
  const photoKey = `${currentUserId ?? ''}|${profileId ?? ''}|${profilePicIndex ?? ''}`;
  const [prevPhotoKey, setPrevPhotoKey] = useState<string | null>(null);
  if (photoKey !== prevPhotoKey) {
    setPrevPhotoKey(photoKey);
    setSelectedProfilePic(0);
    setPhotoOwnerId(null);
    setChoosePicModal(false);
  }

  const loadProfilePicData = useCallback(async (ownerId: string, remoteIndex: unknown) => {
    if (isValidProfilePhotoIndex(remoteIndex, profilePics.length)) {
      return { ownerId, index: remoteIndex, cacheIndex: remoteIndex };
    }
    try {
      const stored = await AsyncStorage.getItem(profilePhotoStorageKey(ownerId));
      const candidate = stored === null ? NaN : Number(stored);
      return {
        ownerId,
        index: isValidProfilePhotoIndex(candidate, profilePics.length) ? candidate : 0,
        cacheIndex: null,
      };
    } catch {
      return { ownerId, index: null, cacheIndex: null };
    }
  }, []);

  const applyProfilePic = useCallback(
    (result: Awaited<ReturnType<typeof loadProfilePicData>>) => {
      if (currentUserRef.current !== result.ownerId) return;
      if (result.index !== null) setSelectedProfilePic(result.index);
      setPhotoOwnerId(result.ownerId);
      if (result.cacheIndex !== null) {
        void AsyncStorage.setItem(
          profilePhotoStorageKey(result.ownerId), String(result.cacheIndex),
        ).catch(() => logger.warn('Unable to cache expert profile photo'));
      }
    }, []);

  useEffect(() => {
    if (!currentUserId || profileId !== currentUserId) return;
    let active = true;
    void loadProfilePicData(currentUserId, profilePicIndex).then((result) => {
      if (active) applyProfilePic(result);
    });
    return () => { active = false; };
  }, [currentUserId, profileId, profilePicIndex, loadProfilePicData, applyProfilePic]);

  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 75, useNativeDriver: true }).start();
  }, [fadeAnim]);

  const handleSelectExpertProfilePic = async (index: number) => {
    const owner = currentUserId;
    if (!owner || safeProfile?.id !== owner || photoSaveInFlight.current ||
        !isValidProfilePhotoIndex(index, profilePics.length)) return;
    photoSaveInFlight.current = true;
    setLoading(true);
    setChoosePicModal(false);

    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (authError || identity.user?.id !== owner || currentUserRef.current !== owner) {
        throw new Error('Stale profile session');
      }

      // Only publish the new selection after the server confirms the row.
      await updateProfilePicture.mutateAsync({ id: owner, profilePictureIndex: index });
      if (currentUserRef.current !== owner) return;
      setSelectedProfilePic(index);
      setPhotoOwnerId(owner);

      try {
        await AsyncStorage.setItem(profilePhotoStorageKey(owner), String(index));
      } catch {
        // The server change succeeded; cache failure is not a failed save.
        logger.warn('Unable to cache expert profile photo');
      }
    } catch {
      if (currentUserRef.current === owner) {
        Alert.alert('Save failed', 'Unable to update your profile photo. Please try again.');
      }
    } finally {
      photoSaveInFlight.current = false;
      setLoading(false);
    }
  };


  const confirmLogout = () => {
    if (loggingOut) return;
    Alert.alert('Logout', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: () => {
        setLoggingOut(true);
        void handleLogout().finally(() => setLoggingOut(false));
      } },
    ]);
  };

  return (
    <LinearGradient
      colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations}
      style={styles.container}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={{ width: 44 }} />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Settings</Text>
        <TouchableOpacity
          style={[styles.refreshButton, (loading || isRefetching) && { opacity: 0.5 }]}
          onPress={() => { void refetchProfile(); }}
          disabled={loading || isRefetching}
          accessibilityRole="button"
          accessibilityLabel="Refresh profile"
          accessibilityState={{ disabled: loading || isRefetching, busy: isRefetching }}
        >
          <Ionicons name="refresh" size={20} color={'#5B4BC4'} />
        </TouchableOpacity>
      </View>

      {/* Profile Section with ScrollView */}
      <ScrollView removeClippedSubviews={false}
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: GLASS_TAB_BAR_SPACE + keyboardInset }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.settingContainer}>
          <Animated.View style={{ opacity: fadeAnim, marginBottom: 16 }}>
            <ProfileProgressRing percent={profileCompletionPercent(safeProfile)}>
              <Image source={profilePics[visibleProfilePhoto]} defaultSource={profilePics[0]} style={styles.profilePic} accessibilityLabel="Profile photo" />
            </ProfileProgressRing>
          </Animated.View>

          <TouchableOpacity style={[styles.editPhotoBtn, loading && { opacity: 0.6 }]} onPress={() => setChoosePicModal(true)} disabled={loading} accessibilityState={{ disabled: loading, busy: loading }}>
            <Text style={[styles.editPhotoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{loading ? 'Saving...' : 'Edit your profile photo'}</Text>
          </TouchableOpacity>

          {/* Expert Information */}
          <View style={styles.infoBox}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="person-circle" size={24} color={'#5B4BC4'} />
              <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Expert Information</Text>
            </View>

            <View style={styles.infoRow}>
              <View style={styles.statIcon}>
                <Ionicons name="person-outline" size={22} color={'#5B4BC4'} />
              </View>
              <View style={styles.statContent}>
                <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Full Name</Text>
                <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.name}</Text>
              </View>
            </View>

            <View style={styles.infoRow}>
              <View style={styles.statIcon}>
                <Ionicons name="id-card-outline" size={22} color={'#5B4BC4'} />
              </View>
              <View style={styles.statContent}>
                <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Registration ID</Text>
                <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.registration_number}</Text>
              </View>
            </View>

            <View style={styles.infoRow}>
              <View style={styles.statIcon}>
                <Ionicons name="mail-outline" size={22} color={'#5B4BC4'} />
              </View>
              <View style={styles.statContent}>
                <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Email</Text>
                <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.email}</Text>
              </View>
            </View>

            {facultyLabel(safeProfile?.course) && (
              <View style={styles.infoRow}>
                <View style={styles.statIcon}>
                  <Ionicons name="school-outline" size={22} color={'#5B4BC4'} />
                </View>
                <View style={styles.statContent}>
                  <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Faculty</Text>
                  <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{facultyLabel(safeProfile?.course)}</Text>
                </View>
              </View>
            )}

            <View style={styles.infoRow}>
                <View style={styles.statIcon}>
                  <Ionicons name="chatbubble-ellipses-outline" size={22} color={'#5B4BC4'} />
                </View>
                <View style={styles.statContent}>
                  <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Bio</Text>
                  <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.bio?.trim() || 'No bio yet'}</Text>
              </View>
            </View>
          </View>

          <AccountSettingsSection profile={safeProfile} userId={currentUserId} />
        <MfaSettingsSection />
        <PasskeySettingsSection />

        {/* Legal */}
        <Text style={[styles.menuGroupTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Legal</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/settings/privacy')} accessibilityRole="button" accessibilityLabel="Privacy Policy">
          <Ionicons name="shield-checkmark-outline" size={20} color={'#5B4BC4'} />
          <Text style={[styles.menuText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Privacy Policy</Text>
          <Ionicons name="chevron-forward" size={18} color={'#4B4560'} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/term')} accessibilityRole="button" accessibilityLabel="Terms of Service">
          <Ionicons name="document-text-outline" size={20} color={'#5B4BC4'} />
          <Text style={[styles.menuText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Terms of Service</Text>
          <Ionicons name="chevron-forward" size={18} color={'#4B4560'} />
        </TouchableOpacity>

        {/* Account */}
        <Text style={[styles.menuGroupTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Account</Text>
        <TouchableOpacity style={styles.menuBtn} onPress={() => router.push('/expert/change-password')} accessibilityRole="button" accessibilityLabel="Change Password">
          <Ionicons name="key-outline" size={20} color={'#5B4BC4'} />
          <Text style={[styles.menuText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change Password</Text>
          <Ionicons name="chevron-forward" size={18} color={'#4B4560'} />
        </TouchableOpacity>

        <BlockedUsersSection userId={currentUserId} />

        {/* Logout sits apart from the menu and asks first, so a stray
            tap never signs the user out. */}
        <TouchableOpacity style={[styles.logoutButton, loggingOut && { opacity: 0.6 }]} onPress={confirmLogout} activeOpacity={0.8} disabled={loggingOut} accessibilityRole="button" accessibilityLabel="Logout" accessibilityState={{ disabled: loggingOut, busy: loggingOut }}>
          <View style={styles.logoutContent}>
            <View style={styles.logoutIconContainer}>
              <Ionicons name="log-out-outline" size={24} color="#D64570" />
            </View>
            <View style={styles.logoutTextContainer}>
              <Text style={[styles.logoutTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{loggingOut ? 'Logging out...' : 'Logout'}</Text>
              <Text style={styles.logoutSubtext}>Log out of your account</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#8A84A3" />
          </View>
        </TouchableOpacity>

        {/* Delete Account Button (Compliance Required) */}
        <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteAccount} accessibilityRole="button" accessibilityLabel="Delete Account and Data">
          <Ionicons name="trash-outline" size={20} color={'#B3261E'} />
          <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete Account & Data</Text>
        </TouchableOpacity>
        </View>
      </ScrollView>

            <DeleteAccountGate
        visible={deleteGateVisible}
        email={session?.user.email ?? safeProfile?.email}
        onClose={() => setDeleteGateVisible(false)}
        onExport={async () => { if (currentUserId) await exportMyData(currentUserId, safeProfile); }}
        onConfirmed={() => { void performDeleteAccount(); }}
      />
      <ProfilePhotoChooser
        visible={choosePicModal}
        selectedIndex={visibleProfilePhoto}
        onSelect={(index) => { void handleSelectExpertProfilePic(index); }}
        onClose={() => setChoosePicModal(false)}
      />
      <PanelTabBar panel="expert" active="settings" />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0E7FA',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    backgroundColor: 'rgba(247, 240, 254, 0.9)',
  },
  backButton: {
    padding: 8,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: '600',
  },
  headerTitle: {
    color: '#171233',
    fontSize: 20,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  refreshButton: {
    padding: 8,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  settingContainer: {
    padding: 20,
  },
  profilePicContainer: {
    overflow: 'hidden',
    borderRadius: 65,
    width: 130,
    maxWidth: '70%',
    aspectRatio: 1,
    marginBottom: 16,
    borderWidth: 4,
    borderColor: '#9B8CE0',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
    alignSelf: 'center',
  },
  profilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  editPhotoBtn: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 24,
    marginBottom: 24,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editPhotoText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  infoBox: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
    width: '100%',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    flex: 1,
    minWidth: 0,
    color: '#5B4BC4',
    fontSize: 18,
    fontWeight: 'bold',
    marginLeft: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: '#EFE9FB',
    borderRadius: 12,
    marginBottom: 8,
  },
  statIcon: {
    width: 40,
    height: 40,
    borderRadius: 24,
    backgroundColor: '#EFE9FB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  statContent: {
    flex: 1,
    minWidth: 0,
  },
  infoLabel: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  infoValue: {
    color: '#171233',
    fontSize: 16,
    fontWeight: '500',
  },
  menuGroupTitle: {
    alignSelf: 'flex-start',
    color: '#4B4560',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 10,
  },
  menuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    minHeight: 56,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E7E0F5',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  menuText: {
    flex: 1,
    color: '#171233',
    fontSize: 16,
    fontWeight: '600',
  },
  // Logout button waisa hi jaisa Admin panel mein hai: card par
  // icon gola, Logout aur neeche chhoti line, aage chevron.
  logoutButton: {
    width: '100%',
    minHeight: 44,
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    marginTop: 8,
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
  logoutTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#171233',
    marginBottom: 2,
  },
  logoutSubtext: {
    fontSize: 13,
    color: '#4B4560',
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 56,
    backgroundColor: '#FBDCE6',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#B3261E',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  logoutText: {
    color: '#B3261E',
    fontSize: 16,
    fontWeight: '700',
  },
  exSettingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 40,
    paddingHorizontal: 24,
    width: '100%',
  },
  exProfilePicContainer: {
    overflow: 'hidden',
    borderRadius: 65,
    width: 130,
    height: 130,
    marginBottom: 16,
    borderWidth: 4,
    borderColor: '#9B8CE0',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  exProfilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  exEditPhotoBtn: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginBottom: 30,
    borderWidth: 2,
    borderColor: '#5B4BC4',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
    elevation: 5,
  },
  exEditPhotoText: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
  },
  exInfoBox: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    width: '100%',
    marginBottom: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E7E0F5',
  },
  exInfoLabel: {
    color: '#4B4560',
    fontSize: 14,
    fontWeight: '500',
  },
  exInfoValue: {
    color: '#171233',
    fontSize: 18,
    fontWeight: 'bold',
  },
  exInfoRow: {
    marginBottom: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
  },
  exSectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginLeft: 8,
    color: '#5B4BC4',
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  exSectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  exStatIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFE9FB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  exStatContent: {
    flex: 1,
    justifyContent: 'center',
  },
  exLogoutBtn: {
    backgroundColor: '#F7F0FE',
    borderRadius: 25,
    paddingVertical: 12,
    paddingHorizontal: 40,
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#B3261E',
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 2.62,
    elevation: 4,
  },
  exLogoutText: {
    color: '#B3261E',
    fontWeight: 'bold',
    fontSize: 16,
    letterSpacing: 1,
  },
  exProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 20,
    paddingHorizontal: 10,
  },
  exInfoGrid: {
    width: '100%',
  },
  exInfoRowContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  exInfoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFE9FB',
    borderRadius: 12,
    padding: 16,
    flex: 1,
    marginHorizontal: 4,
  },
  exInfoItemLeft: {
    marginRight: 8,
  },
  exInfoItemRight: {
    marginLeft: 8,
  },
  exInfoItemFull: {
    marginHorizontal: 0,
  },
  exActionRow: {
    width: '100%',
    alignItems: 'center',
    marginTop: 20,
  },
});

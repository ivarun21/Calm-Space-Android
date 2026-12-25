import { topSafePadding } from '@/lib/topSafePadding';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/Colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { profilePics } from '@/constants/ProfilePhotos';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { isValidProfilePhotoIndex, profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { useProfile, useUpdateProfilePicture, useDeleteAccount } from '@/api/Profile';
import { handleLogout } from '@/api/OtherMethods';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { BlockedUsersSection } from '@/components/settings/BlockedUsersSection';
import { AdminRoleSwitchSection } from '@/components/settings/AdminRoleSwitchSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { DeleteAccountGate } from '@/components/settings/DeleteAccountGate';
import { ProfilePhotoChooser } from '@/components/settings/ProfilePhotoChooser';
import { ProfileProgressRing } from '@/components/settings/ProfileProgressRing';
import { profileCompletionPercent } from '@/lib/profileCompletion';
import { exportMyData } from '@/lib/dataExport';
import { logger } from '@/lib/logger';
import { friendlyErrorMessage } from '@/lib/userError';
import { legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { clearLocalAccountData } from '@/lib/sessionLogout';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { facultyLabel } from '@/constants/courses';
import { roleLabel } from '@/lib/profileBio';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { AutoRetry } from '@/components/AutoRetry';
import { usePrefetchRoutes } from '@/lib/usePrefetchRoutes';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);


// Settings, Profile aur Edit Profile alag-alag route screens
// hain, ek hi screen ke andar view swap nahi hota. Pehle view
// badalte hi purani Settings cards (elevation wali) naye
// Profile content ke upar ghost bankar overlap ho jati thi,
// key badalna bhi use rok nahi paya. Alag screen par purani
// screen stack me detach ho jati hai, overlap ka raasta hi
// band. Har route apna ek hi view dikhata hai.
export default function StudentSetting({ initialView = 'settings' }: { initialView?: 'settings' | 'profile' | 'edit' } = {}) {
  const keyboardInset = useKeyboardComposerInset();
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const photoSaveInFlight = useRef(false);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const router = useRouter();
  const [fadeAnim] = useState(() => new Animated.Value(1));

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  useLayoutEffect(() => {
    currentUserRef.current = currentUserId;
  }, [currentUserId]);
  const { data: profile, isError: profileError, refetch: refetchProfile } = useProfile(currentUserId);
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;
  const updateProfilePicture = useUpdateProfilePicture();
  const deleteAccount = useDeleteAccount();
  const deletionInFlight = useRef(false);
  const [deleteGateVisible, setDeleteGateVisible] = useState(false);
  const view = initialView;
  const [loggingOut, setLoggingOut] = useState(false);

  // Profile/Edit se back matlab pichhli screen (Settings ya
  // Profile) par lautna; stack me kuch na ho to Settings.
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/student/student-setting' as never);
  };
  // Agli screen peeche taiyaar rakho, dabate hi turant khule.
  usePrefetchRoutes(
    view === 'settings' ? ['/student/student-profile']
      : view === 'profile' ? ['/student/student-profile-edit'] : [],
  );

  // Photo source badle (account ya server photo) to purani photo
  // render me hi hata do; nayi neeche wale effect se aayegi.
  const profilePicSourceKey =
    `${currentUserId ?? ''}:${safeProfile?.id ?? ''}:${safeProfile?.profile_picture_index ?? ''}`;
  const [prevProfilePicSourceKey, setPrevProfilePicSourceKey] =
    useState(profilePicSourceKey);
  if (prevProfilePicSourceKey !== profilePicSourceKey) {
    setPrevProfilePicSourceKey(profilePicSourceKey);
    setSelectedProfilePic(0);
    setPhotoOwnerId(null);
    setChoosePicModal(false);
  }

  // Prefer the server photo; use only this authenticated user's local key.
  const hasSafeProfile = Boolean(safeProfile);
  const safeProfilePicIndex = safeProfile?.profile_picture_index;
  useEffect(() => {
    let active = true;
    if (!currentUserId || !hasSafeProfile) {
      return () => { active = false; };
    }

    const loadProfilePic = async () => {
      const remoteIndex = safeProfilePicIndex;
      if (isValidProfilePhotoIndex(remoteIndex, profilePics.length)) {
        if (active && currentUserRef.current === currentUserId) {
          setSelectedProfilePic(remoteIndex);
          setPhotoOwnerId(currentUserId);
        }
        try {
          await AsyncStorage.setItem(profilePhotoStorageKey(currentUserId), String(remoteIndex));
        } catch {
          logger.warn('Unable to cache student profile photo');
        }
        return;
      }
      try {
        const stored = await AsyncStorage.getItem(profilePhotoStorageKey(currentUserId));
        const candidate = stored === null ? NaN : Number(stored);
        if (active && currentUserRef.current === currentUserId) {
          setSelectedProfilePic(isValidProfilePhotoIndex(candidate, profilePics.length) ? candidate : 0);
          setPhotoOwnerId(currentUserId);
        }
      } catch {
        if (active && currentUserRef.current === currentUserId) setPhotoOwnerId(currentUserId);
      }
    };
    void loadProfilePic();
    return () => { active = false; };
  }, [currentUserId, hasSafeProfile, safeProfilePicIndex]);

  const handleSelectProfilePic = async (index: number) => {
    const owner = currentUserId;
    if (!owner || safeProfile?.id !== owner || photoSaveInFlight.current ||
        !isValidProfilePhotoIndex(index, profilePics.length)) return;
    photoSaveInFlight.current = true;
    setChoosePicModal(false);
    try {
      const { data: identity, error: authError } = await supabase.auth.getUser();
      if (authError || identity.user?.id !== owner || currentUserRef.current !== owner) {
        throw new Error('Stale profile session');
      }

      await updateProfilePicture.mutateAsync({ id: owner, profilePictureIndex: index });
      if (currentUserRef.current !== owner) return;
      setSelectedProfilePic(index);
      setPhotoOwnerId(owner);
      try {
        await AsyncStorage.setItem(profilePhotoStorageKey(owner), String(index));
      } catch {
        logger.warn('Unable to cache student profile photo');
      }
    } catch {
      if (currentUserRef.current === owner) {
        Alert.alert('Save failed', 'Unable to update your profile photo. Please try again.');
      }
    } finally {
      photoSaveInFlight.current = false;
    }
  };

  // Handle Account Deletion logic (Compliance Requirement)
  const performDeleteAccount = async () => {
            if (deletionInFlight.current || !session?.user.id) return;
            deletionInFlight.current = true;
            const deletedUserId = session.user.id;
            const legacyReg = safeProfile?.id === deletedUserId && safeProfile.registration_number != null
              ? String(safeProfile.registration_number) : null;

            let signOutFailed = false;
            try {
              // Keep local drafts until the server confirms deletion.
              const result = await deleteAccount.mutateAsync(deletedUserId);
              signOutFailed = result.signOutFailed;
            } catch (deletionError) {
              logger.error('Account deletion was not completed');
              Alert.alert('Deletion failed', friendlyErrorMessage(deletionError, 'Your account could not be deleted. Please check your connection and try again.'));
              deletionInFlight.current = false;
              return;
            }

            // Server deletion confirmed: remove every local trace of the
            // account BEFORE reporting success.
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

  // Fade in animation for profile picture
  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 75,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  if (profileError && !safeProfile) {
    return (
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.container}>
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Could not load your profile. Please check your connection.</Text>
          <AutoRetry onRetry={() => { void refetchProfile(); }} />
        </View>
        <PanelTabBar panel="student" active="settings" />
      </LinearGradient>
    );
  }

  // isLoading par screen nahi rokte: shell turant khulta hai,
  // profile data aate hi bhar jata hai. Query slow ho to bhi
  // Profile page minutes tak spinner par nahi atakta.


  const exportData = async () => {
    if (!currentUserId || !safeProfile) return;
    try { await exportMyData(currentUserId, safeProfile); }
    catch { Alert.alert('Export failed', 'Your data could not be exported. Please try again.'); }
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

  const row = (icon: string, label: string, onPress?: () => void, right?: React.ReactNode, sub?: string) => (
    <TouchableOpacity key={label} onPress={onPress} disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={label}
      style={styles.designRow}>
      <View style={styles.designRowIcon}>
        <Ionicons name={icon as never} size={20} color="#4B4560" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.designRowText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
        {!!sub && <Text style={styles.designRowSub}>{sub}</Text>}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color="#8A84A3" /> : null)}
    </TouchableOpacity>
  );
  const infoRow = (icon: string, label: string, value?: string | number | null) => (
    <View key={label} style={styles.infoRow}>
      <View style={styles.statIcon}><Ionicons name={icon as never} size={22} color={'#5B4BC4'} /></View>
      <View style={styles.statContent}>
        <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
        <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{value ?? '—'}</Text>
      </View>
    </View>
  );

  return (
    // Root opaque gradient hai: neeche wali screen iske
    // through kabhi nahi dikhegi.
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={styles.container}>
      <View style={styles.designHeader}>
        {view !== 'settings' ? (
          <TouchableOpacity onPress={goBack}
            style={styles.headerBtn} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={20} color="#171233" />
          </TouchableOpacity>
        ) : <View style={styles.headerBtn} />}
        <Text style={[styles.designHeaderTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          {view === 'settings' ? 'Settings' : view === 'profile' ? 'Profile' : 'Edit Profile'}
        </Text>
        {view === 'settings' ? (
          <TouchableOpacity onPress={() => router.push('/student/student-profile' as never)} accessibilityRole="button" accessibilityLabel="View profile">
            <Image source={profilePics[visibleProfilePhoto]} style={styles.headerAvatar} />
          </TouchableOpacity>
        ) : <View style={styles.headerBtn} />}
      </View>

      {/* Har route ek hi view dikhata hai; clipped subviews
          band taaki elevated cards ghost na banein. */}
      <ScrollView key={view} removeClippedSubviews={false} style={styles.scrollView} contentContainerStyle={[styles.scrollContent, { paddingBottom: GLASS_TAB_BAR_SPACE + keyboardInset }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View key={view} style={styles.settingContainer}>

        {view === 'settings' && (<>
          <Text style={[styles.groupLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>ACCOUNT</Text>
          <View style={styles.groupCard}>{row('person-outline', 'Personal Info', () => router.push('/student/student-profile' as never))}</View>

          <Text style={[styles.groupLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>PRIVACY</Text>
          <View style={styles.groupCard}>
            {row('shield-checkmark-outline', 'Privacy Policy', () => router.push('/settings/privacy'))}
            {row('document-text-outline', 'Terms of Service', () => router.push('/term'))}
            {row('download-outline', 'Export my data', () => { void exportData(); })}
          </View>

          <Text style={[styles.groupLab, { color: '#9D174D' }]}><Ionicons name="warning-outline" size={14} color="#9D174D" /> CRISIS SUPPORT</Text>
          <View style={styles.groupCard}>
            {row('call-outline', 'Helplines', () => router.push('/student/emergency' as never), undefined, '24/7 Professional Support')}
            {row('help-circle-outline', 'Need Help?', () => router.push('/help' as never), undefined, 'Message our support team')}
          </View>

          <View style={{ width: '100%' }}>
            <AdminRoleSwitchSection profile={safeProfile} userId={currentUserId} />
          </View>

          <Text style={[styles.groupLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>ACCOUNT SECURITY</Text>
          <View style={styles.groupCard}>
            {row('key-outline', 'Change Password', () => router.push('/student/change-password'))}
          </View>
          <View style={{ width: '100%' }}>
            <MfaSettingsSection />
            <PasskeySettingsSection />
          </View>

          <BlockedUsersSection userId={currentUserId} />

          <TouchableOpacity style={[styles.logoutButton, loggingOut && { opacity: 0.6 }]} onPress={confirmLogout} activeOpacity={0.8}
            disabled={loggingOut}
            accessibilityRole="button" accessibilityLabel="Logout"
            accessibilityState={{ disabled: loggingOut, busy: loggingOut }}>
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
          <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteAccount}
            accessibilityRole="button" accessibilityLabel="Delete Account and Data">
            <Ionicons name="trash-outline" size={20} color={'#B3261E'} />
            <Text style={[styles.logoutText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Delete Account & Data</Text>
          </TouchableOpacity>
        </>)}

        {view === 'profile' && (<>
          <Animated.View style={{ opacity: fadeAnim, marginBottom: 16 }}>
            <ProfileProgressRing percent={profileCompletionPercent(safeProfile)}>
              <Image source={profilePics[visibleProfilePhoto]} style={styles.profilePic} />
            </ProfileProgressRing>
          </Animated.View>
          <TouchableOpacity style={styles.editPhotoBtn} onPress={() => setChoosePicModal(true)}
            accessibilityRole="button" accessibilityLabel="Edit your profile photo">
            <Text style={[styles.editPhotoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit your profile photo</Text>
          </TouchableOpacity>
          <Text style={[styles.profileName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.name?.trim() || 'Your Profile'}</Text>
          <Text style={styles.profileSub}>{safeProfile?.bio?.trim() || (safeProfile?.username ? `@${safeProfile.username}` : 'Finding my peace')}</Text>

          <View style={styles.statRow}>
            <View style={styles.statCard}>
              <Text style={[styles.statVal, styles.statValReg]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.55}>{safeProfile?.registration_number ?? '—'}</Text>
              <Text style={[styles.statLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="id-card-outline" size={14} color="#4B4560" /> Registration No.</Text>
            </View>
            <View style={[styles.statCard, { backgroundColor: '#FBDCE6' }]}>
              <Text style={[styles.statVal, { color: '#171233' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{roleLabel(safeProfile?.type) || '—'}</Text>
              <Text style={[styles.statLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}><Ionicons name="flag-outline" size={14} color="#4B4560" /> Account Type</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.editProfileBtn} onPress={() => router.push('/student/student-profile-edit' as never)}
            accessibilityRole="button" accessibilityLabel="Edit Profile">
            <Text style={[styles.editProfileText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit Profile</Text>
          </TouchableOpacity>

          <View style={styles.infoBox}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="person-circle" size={24} color={'#5B4BC4'} />
              <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Profile Information</Text>
            </View>
            {infoRow('person-outline', 'Full Name', safeProfile?.name)}
            {!!safeProfile?.username && infoRow('at-outline', 'Username', `@${safeProfile.username}`)}
            {infoRow('id-card-outline', 'Registration Number', safeProfile?.registration_number)}
            {infoRow('mail-outline', 'Email', safeProfile?.email)}
            {infoRow('call-outline', 'Phone', safeProfile?.phone_number)}
            {!!facultyLabel(safeProfile?.course) && infoRow('school-outline', 'Faculty', facultyLabel(safeProfile?.course))}
            {infoRow('chatbubble-ellipses-outline', 'Bio', safeProfile?.bio?.trim() || 'No bio yet')}
          </View>
        </>)}

        {view === 'edit' && (<>
          <TouchableOpacity onPress={() => setChoosePicModal(true)} style={{ alignItems: 'center' }}
            accessibilityRole="button" accessibilityLabel="Change Photo">
            <ProfileProgressRing percent={profileCompletionPercent(safeProfile)} size={120}>
              <Image source={profilePics[visibleProfilePhoto]} style={styles.editPic} />
            </ProfileProgressRing>
            <Text style={[styles.changePhotoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change{'\n'}Photo</Text>
          </TouchableOpacity>
          <View style={{ width: '100%', marginTop: 18 }}>
            <Text style={[styles.editLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Full Name</Text>
            <View style={styles.darkPill}><Text style={[styles.darkPillText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.name ?? '—'}</Text></View>
            <AccountSettingsSection profile={safeProfile} userId={currentUserId} section="edit" />
            <Text style={[styles.editLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Email</Text>
            <View style={styles.darkPill}><Text style={styles.darkPillText}>{safeProfile?.email ?? '—'}</Text></View>
            <TouchableOpacity style={styles.cancelBtn} onPress={goBack}
              accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={[styles.cancelText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </>)}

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
        onSelect={(index) => { void handleSelectProfilePic(index); }}
        onClose={() => setChoosePicModal(false)}
      />
      <PanelTabBar panel="student" active="settings" isPeer={safeProfile?.type === 'PEER'} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F0E7FA',
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: HEADER_TOP_PADDING,
    paddingBottom: 20,
    paddingHorizontal: 16,
    backgroundColor: '#F7F0FE',
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
    shadowColor: '#8B7AC8',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 5,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#F7F0FE',
    borderRadius: 22,
    borderWidth: 2,
    borderColor: '#5B4BC4',
    shadowColor: '#8B7AC8',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  backButtonText: {
    color: '#5B4BC4',
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.05)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 2,
  },
  headerSpacer: {
    width: 80,
  },
  settingContainer: {
    // flex:1 nahi: ScrollView ke andar height viewport par ruk
    // jaati thi, lamba content uske bahar overlap karta tha.
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 40,
    paddingHorizontal: 24,
    width: '100%',
  },
  profilePicContainer: {
    overflow: 'hidden',
    borderRadius: 65,
    width: 130,
    height: 130,
    marginBottom: 16,
    borderWidth: 4,
    borderColor: '#9B8CE0',
    shadowColor: '#8B7AC8',
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 8,
  },
  profilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  welcomeText: {
    textAlign: 'center',
    alignSelf: 'stretch',
    color: '#5B4BC4',
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  editPhotoBtn: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginBottom: 30,
    borderWidth: 2,
    borderColor: '#5B4BC4',
    shadowColor: '#8B7AC8',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editPhotoText: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
  },
  infoBox: {
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    padding: 20,
    width: '100%',
    marginBottom: 20,
    shadowColor: '#8B7AC8',
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.12,
    shadowRadius: 4.65,
    elevation: 6,
    borderWidth: 1,
    borderColor: '#E7E0F5',
  },
  infoLabel: {
    color: '#4B4560',
    fontSize: 14,
    fontWeight: '500',
  },
  infoValue: {
    color: '#171233',
    fontSize: 18,
    fontWeight: 'bold',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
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
    borderRadius: 28,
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
    marginTop: 26,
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
    borderRadius: 28,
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
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginLeft: 8,
    color: '#5B4BC4',
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#171233',
    fontSize: 18,
    fontWeight: '500',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFE9FB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  statContent: {
    flex: 1,
    justifyContent: 'center',
  },

  designHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 10 },
  designHeaderTitle: { flex: 1, textAlign: 'center', fontSize: 24, fontWeight: '800', color: '#171233' },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#F3B8CD' },
  groupLab: { alignSelf: 'flex-start', fontSize: 12, letterSpacing: 1.2, fontWeight: '700', color: '#4B4560', marginTop: 22, marginBottom: 10 },
  groupCard: { width: '100%', backgroundColor: '#F7F0FE', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 6, marginBottom: 6, shadowColor: '#8B7AC8', shadowOpacity: 0.12, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  designRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingVertical: 8 },
  designRowIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#EFE9FB', alignItems: 'center', justifyContent: 'center' },
  designRowText: { fontSize: 16, fontWeight: '600', color: '#171233' },
  designRowSub: { fontSize: 13, color: '#4B4560', marginTop: 2 },
  profileName: { fontSize: 26, fontWeight: '800', color: '#171233', textAlign: 'center', paddingHorizontal: 16 },
  profileSub: { fontSize: 15, color: '#4B4560', textAlign: 'center', marginTop: 6, marginBottom: 22, paddingHorizontal: 16 },
  statRow: { flexDirection: 'row', gap: 14, width: '100%', marginBottom: 20 },
  statCard: { flex: 1, backgroundColor: '#E3EAFB', borderRadius: 24, padding: 20, alignItems: 'center', minHeight: 104, justifyContent: 'center' },
  statVal: { fontSize: 24, fontWeight: '800', color: '#171233' },
  statValReg: { fontSize: 16 },
  statLab: { fontSize: 13, color: '#4B4560', marginTop: 6, textAlign: 'center' },
  editProfileBtn: { width: '100%', minHeight: 58, borderRadius: 29, backgroundColor: '#5B4BC4', alignItems: 'center', justifyContent: 'center' },
  editProfileText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  editPic: { width: 120, height: 120, borderRadius: 60, borderWidth: 2, borderColor: '#171233' },
  changePhotoText: { textAlign: 'center', fontSize: 14, fontWeight: '600', color: '#171233', marginTop: 10, lineHeight: 19 },
  editLab: { fontSize: 13, fontWeight: '600', color: '#4B4560', marginBottom: 6 },
  darkPill: { backgroundColor: '#EFE9FB', borderRadius: 26, borderWidth: 1, borderColor: '#E7E0F5', minHeight: 56, justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 10, marginBottom: 14 },
  darkPillText: { color: '#171233', fontSize: 15 },
  cancelBtn: { minHeight: 54, borderRadius: 27, borderWidth: 1.5, borderColor: '#D5DEF5', backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#4B4560' },
});

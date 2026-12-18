import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View, StatusBar } from 'react-native';
import { Colors } from '@/constants/Colors';
import { profilePics } from '@/constants/ProfilePhotos';
import { useAuth } from '@/providers/AuthProvider';
import { supabase } from '@/lib/supabase';
import { isValidProfilePhotoIndex, profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { useProfile, useUpdateProfilePicture, useDeleteAccount } from '@/api/Profile';
import { handleLogout } from '@/api/OtherMethods';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { MfaSettingsSection } from '@/components/settings/MfaSettingsSection';
import { PasskeySettingsSection } from '@/components/settings/PasskeySettingsSection';
import { DeleteAccountGate } from '@/components/settings/DeleteAccountGate';
import { ProfilePhotoChooser } from '@/components/settings/ProfilePhotoChooser';
import { exportMyData } from '@/lib/dataExport';
import { logger } from '@/lib/logger';
import { friendlyErrorMessage } from '@/lib/userError';
import { journalStorageKeys, toolkitGratitudeKey, legacyToolkitGratitudeKey } from '@/lib/journalStorage';
import { accountDeletionExtraKeys } from '@/lib/localDataCleanup';
import { chatAliasKeysForUser } from '@/lib/chatAliasStorage';
import { chatClearKeysForUser } from '@/lib/chatClearStorage';
import { Alert } from '@/lib/appAlert';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { facultyLabel } from '@/constants/courses';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(50, (StatusBar.currentHeight ?? 0) + 20);


export default function StudentSetting() {
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const photoSaveInFlight = useRef(false);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const router = useRouter();
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  currentUserRef.current = currentUserId;
  const { data: profile, isLoading } = useProfile(currentUserId);
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;
  const updateProfilePicture = useUpdateProfilePicture();
  const deleteAccount = useDeleteAccount();
  const deletionInFlight = useRef(false);
  const [deleteGateVisible, setDeleteGateVisible] = useState(false);
  const [view, setView] = useState<'settings' | 'profile' | 'edit' | 'prefs'>('settings');

  // Prefer the server photo; use only this authenticated user's local key.
  useEffect(() => {
    let active = true;
    setSelectedProfilePic(0);
    setPhotoOwnerId(null);
    setChoosePicModal(false);
    if (!currentUserId || profile?.id !== currentUserId) {
      return () => { active = false; };
    }

    const loadProfilePic = async () => {
      const remoteIndex = profile.profile_picture_index;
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
  }, [currentUserId, profile?.id, profile?.profile_picture_index]);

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
            const legacyReg = profile?.id === deletedUserId && profile.registration_number != null
              ? String(profile.registration_number) : null;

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
              const savedKeys = await AsyncStorage.getAllKeys();
              await AsyncStorage.multiRemove([
                ...journalStorageKeys(deletedUserId),
                toolkitGratitudeKey(deletedUserId),
                ...chatAliasKeysForUser(deletedUserId, savedKeys),
                ...chatClearKeysForUser(deletedUserId, savedKeys),
                ...(legacyReg ? [legacyToolkitGratitudeKey(legacyReg)] : []),
                ...accountDeletionExtraKeys(deletedUserId, savedKeys),
                profilePhotoStorageKey(deletedUserId),
              ]);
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
      duration: 800,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim]);

  if (isLoading) {
    return (
      <LinearGradient
        colors={[Colors.background, Colors.backgroundLight, Colors.accentLight]}
        style={styles.container}
      >
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>Loading your data...</Text>
        </View>
      </LinearGradient>
    );
  }


  const confirmLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: () => { void handleLogout(); } },
    ]);
  };

  const row = (icon: string, label: string, onPress?: () => void, right?: React.ReactNode, sub?: string) => (
    <TouchableOpacity key={label} onPress={onPress} disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={label}
      style={styles.designRow}>
      <View style={styles.designRowIcon}>
        <Ionicons name={icon as never} size={20} color="#5F4B8B" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.designRowText} numberOfLines={1}>{label}</Text>
        {!!sub && <Text style={styles.designRowSub} numberOfLines={1}>{sub}</Text>}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color="#8A8F98" /> : null)}
    </TouchableOpacity>
  );
  const infoRow = (icon: string, label: string, value?: string | number | null) => (
    <View key={label} style={styles.infoRow}>
      <View style={styles.statIcon}><Ionicons name={icon as never} size={22} color={Colors.primary} /></View>
      <View style={styles.statContent}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value ?? '—'}</Text>
      </View>
    </View>
  );

  return (
    <LinearGradient colors={['#FCFAFF', '#F6EAFE', '#F4ECFB']} style={styles.container}>
      <View style={styles.designHeader}>
        {view !== 'settings' ? (
          <TouchableOpacity onPress={() => setView(view === 'edit' ? 'profile' : 'settings')}
            style={styles.headerBtn} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={20} color="#111318" />
          </TouchableOpacity>
        ) : <View style={styles.headerBtn} />}
        <Text style={styles.designHeaderTitle} numberOfLines={1}>
          {view === 'settings' ? 'Settings' : view === 'profile' ? 'Profile' : view === 'edit' ? 'Edit Profile' : 'Notifications'}
        </Text>
        {view === 'settings' ? (
          <TouchableOpacity onPress={() => setView('profile')} accessibilityRole="button" accessibilityLabel="View profile">
            <Image source={profilePics[visibleProfilePhoto]} style={styles.headerAvatar} />
          </TouchableOpacity>
        ) : view === 'profile' ? (
          <TouchableOpacity onPress={() => router.push('/student/student-home' as never)}
            style={styles.headerBtn} accessibilityRole="button" accessibilityLabel="Announcements on home">
            <Ionicons name="notifications-outline" size={21} color="#111318" />
          </TouchableOpacity>
        ) : <View style={styles.headerBtn} />}
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.settingContainer}>

        {view === 'settings' && (<>
          <Text style={styles.groupLab}>ACCOUNT</Text>
          <View style={styles.groupCard}>{row('person-outline', 'Personal Info', () => setView('profile'))}</View>

          <Text style={styles.groupLab}>PREFERENCES</Text>
          <View style={styles.groupCard}>
            {row('notifications-outline', 'Notifications', () => setView('prefs'))}
            {row('moon-outline', 'Dark Mode', undefined,
              <Switch value={false} disabled accessibilityLabel="Dark Mode, forced light theme"
                trackColor={{ false: '#D8DEE8', true: '#49556B' }} thumbColor="#FFFFFF" />)}
            {row('language-outline', 'Language', undefined,
              <Text style={styles.designRowSub}>English</Text>)}
          </View>

          <Text style={styles.groupLab}>PRIVACY</Text>
          <View style={styles.groupCard}>
            {row('shield-checkmark-outline', 'Privacy Policy', () => router.push('/settings/privacy'))}
            {row('document-text-outline', 'Terms of Service', () => router.push('/term'))}
          </View>

          <Text style={[styles.groupLab, { color: '#C94F6D' }]}>⚠ CRISIS SUPPORT</Text>
          <View style={styles.groupCard}>
            {row('call-outline', 'Helplines', () => router.push('/student/emergency' as never), undefined, '24/7 Professional Support')}
            {row('heart-outline', 'Emergency Contacts', () => router.push('/student/emergency' as never))}
          </View>

          <Text style={styles.groupLab}>ACCOUNT SECURITY</Text>
          <View style={styles.groupCard}>
            {row('key-outline', 'Change Password', () => router.push('/student/change-password'))}
          </View>
          <View style={{ width: '100%' }}>
            <MfaSettingsSection />
            <PasskeySettingsSection />
          </View>

          <TouchableOpacity style={styles.logoutTextBtn} onPress={confirmLogout}
            accessibilityRole="button" accessibilityLabel="Logout">
            <Text style={styles.logoutText}>Log Out</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.deleteBtn} onPress={handleDeleteAccount}
            accessibilityRole="button" accessibilityLabel="Delete Account and Data">
            <Ionicons name="trash-outline" size={20} color={Colors.error} />
            <Text style={styles.logoutText} numberOfLines={1}>Delete Account & Data</Text>
          </TouchableOpacity>
        </>)}

        {view === 'prefs' && (
          <View style={{ width: '100%' }}>
            <AccountSettingsSection profile={safeProfile} userId={currentUserId} section="prefs" />
          </View>
        )}

        {view === 'profile' && (<>
          <Animated.View style={[styles.profilePicContainer, { opacity: fadeAnim }]}>
            <Image source={profilePics[visibleProfilePhoto]} style={styles.profilePic} />
          </Animated.View>
          <TouchableOpacity style={styles.editPhotoBtn} onPress={() => setChoosePicModal(true)}
            accessibilityRole="button" accessibilityLabel="Edit your profile photo">
            <Text style={styles.editPhotoText}>Edit your profile photo</Text>
          </TouchableOpacity>
          <Text style={styles.profileName}>{profile?.name}</Text>
          <Text style={styles.profileSub}>{profile?.bio?.trim() || (profile?.username ? `@${profile.username}` : 'Finding my peace')}</Text>

          <View style={styles.statRow}>
            <View style={styles.statCard}>
              <Text style={styles.statVal}>{profile?.registration_number ?? '—'}</Text>
              <Text style={styles.statLab}>▦ Registration No.</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statVal}>{profile?.type ?? '—'}</Text>
              <Text style={styles.statLab}>⚑ Account Type</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.editProfileBtn} onPress={() => setView('edit')}
            accessibilityRole="button" accessibilityLabel="Edit Profile">
            <Text style={styles.editProfileText}>Edit Profile</Text>
          </TouchableOpacity>

          <View style={{ width: '100%', marginTop: 22 }}>
            <View style={styles.groupCard}>
              {row('book-outline', 'My Journal Archive', () => router.push('/student/journal' as never), undefined, 'Review your past reflections')}
            </View>
            <View style={styles.groupCard}>
              {row('musical-notes-outline', 'Saved Playlists', () => router.push('/student/mood-playlists' as never), undefined, 'Your favourite calming tracks')}
            </View>
            <View style={styles.groupCard}>
              {row('settings-outline', 'Settings', () => setView('settings'))}
            </View>
          </View>

          <View style={styles.infoBox}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="person-circle" size={24} color={Colors.primary} />
              <Text style={styles.sectionTitle}>Student Information</Text>
            </View>
            {infoRow('person-outline', 'Full Name', profile?.name)}
            {!!profile?.username && infoRow('at-outline', 'Username', `@${profile.username}`)}
            {infoRow('id-card-outline', 'Registration Number', profile?.registration_number)}
            {infoRow('mail-outline', 'Email', profile?.email)}
            {infoRow('call-outline', 'Phone', profile?.phone_number)}
            {!!facultyLabel(profile?.course) && infoRow('school-outline', 'Faculty', facultyLabel(profile?.course))}
            {infoRow('chatbubble-ellipses-outline', 'Bio', profile?.bio?.trim() || 'No bio yet')}
          </View>
        </>)}

        {view === 'edit' && (<>
          <TouchableOpacity onPress={() => setChoosePicModal(true)} style={{ alignItems: 'center' }}
            accessibilityRole="button" accessibilityLabel="Change Photo">
            <Image source={profilePics[visibleProfilePhoto]} style={styles.editPic} />
            <Text style={styles.changePhotoText}>Change{'\n'}Photo</Text>
          </TouchableOpacity>
          <View style={{ width: '100%', marginTop: 18 }}>
            <Text style={styles.editLab}>Full Name</Text>
            <View style={styles.darkPill}><Text style={styles.darkPillText} numberOfLines={1}>{profile?.name ?? '—'}</Text></View>
            <AccountSettingsSection profile={safeProfile} userId={currentUserId} section="edit" />
            <Text style={styles.editLab}>Email</Text>
            <View style={styles.darkPill}><Text style={styles.darkPillText} numberOfLines={1}>{profile?.email ?? '—'}</Text></View>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setView('profile')}
              accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={styles.cancelText}>Cancel</Text>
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
      <PanelTabBar panel="student" active="settings" isPeer={profile?.type === 'PEER'} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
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
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    shadowColor: Colors.shadow,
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
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.primary,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  backButtonText: {
    color: Colors.primary,
    fontSize: 16,
    fontWeight: 'bold',
  },
  headerTitle: {
    color: Colors.text,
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
    flex: 1,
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
    borderColor: Colors.accent,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.2,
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
    color: Colors.primary,
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
    textShadowColor: 'rgba(0, 0, 0, 0.1)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 1,
  },
  editPhotoBtn: {
    backgroundColor: Colors.white,
    borderRadius: 20,
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginBottom: 30,
    borderWidth: 2,
    borderColor: Colors.primary,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editPhotoText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  infoBox: {
    backgroundColor: Colors.white,
    borderRadius: 16,
    padding: 20,
    width: '100%',
    marginBottom: 20,
    shadowColor: Colors.shadow,
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.15,
    shadowRadius: 4.65,
    elevation: 6,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  infoLabel: {
    color: Colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  infoValue: {
    color: Colors.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  menuGroupTitle: {
    alignSelf: 'flex-start',
    color: Colors.textSecondary,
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
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  menuText: {
    flex: 1,
    color: Colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 56,
    backgroundColor: Colors.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingHorizontal: 16,
    marginTop: 28,
    marginBottom: 10,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 56,
    backgroundColor: '#F7F2FC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.error,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  logoutText: {
    color: Colors.error,
    fontSize: 16,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginLeft: 8,
    color: Colors.primary,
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
    color: Colors.text,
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
    backgroundColor: Colors.backgroundLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  statContent: {
    flex: 1,
    justifyContent: 'center',
  },

  designHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 20, paddingBottom: 10 },
  designHeaderTitle: { flex: 1, textAlign: 'center', fontSize: 24, fontWeight: '800', color: '#111318' },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerAvatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#E9A5B4' },
  groupLab: { alignSelf: 'flex-start', fontSize: 12, letterSpacing: 1.2, fontWeight: '700', color: '#8A8F98', marginTop: 22, marginBottom: 10 },
  groupCard: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 24, paddingHorizontal: 16, paddingVertical: 6, marginBottom: 6, shadowColor: '#C3A6E8', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  designRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, paddingVertical: 8 },
  designRowIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#EAF3EC', alignItems: 'center', justifyContent: 'center' },
  designRowText: { fontSize: 16, fontWeight: '600', color: '#111318' },
  designRowSub: { fontSize: 13, color: '#8A8F98', marginTop: 2 },
  logoutTextBtn: { minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 26 },
  profileName: { fontSize: 26, fontWeight: '800', color: '#111318', textAlign: 'center' },
  profileSub: { fontSize: 15, color: '#8A8F98', textAlign: 'center', marginTop: 6, marginBottom: 22, paddingHorizontal: 16 },
  statRow: { flexDirection: 'row', gap: 14, width: '100%', marginBottom: 20 },
  statCard: { flex: 1, backgroundColor: '#DCE6FA', borderRadius: 24, padding: 20, alignItems: 'center', minHeight: 104, justifyContent: 'center' },
  statVal: { fontSize: 24, fontWeight: '800', color: '#111318' },
  statLab: { fontSize: 13, color: '#5F6B7A', marginTop: 6, textAlign: 'center' },
  editProfileBtn: { width: '100%', minHeight: 58, borderRadius: 29, backgroundColor: '#49556B', alignItems: 'center', justifyContent: 'center' },
  editProfileText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  editPic: { width: 120, height: 120, borderRadius: 60, borderWidth: 2, borderColor: '#111318' },
  changePhotoText: { textAlign: 'center', fontSize: 14, fontWeight: '600', color: '#111318', marginTop: 10, lineHeight: 19 },
  editLab: { fontSize: 13, fontWeight: '600', color: '#3D4452', marginBottom: 6 },
  darkPill: { backgroundColor: '#49556B', borderRadius: 26, minHeight: 56, justifyContent: 'center', paddingHorizontal: 22, marginBottom: 14 },
  darkPillText: { color: '#FFFFFF', fontSize: 15 },
  cancelBtn: { minHeight: 54, borderRadius: 27, borderWidth: 1.5, borderColor: '#C9D6E8', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#3D4452' },
});

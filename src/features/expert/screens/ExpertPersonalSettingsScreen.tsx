import { topSafePadding } from '@/lib/topSafePadding';
import { logger } from '@/lib/logger';
import { Colors } from '@/constants/Colors';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { profilePics } from '@/constants/ProfilePhotos';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile, useUpdateProfilePicture } from '@/api/Profile';
import { AccountSettingsSection } from '@/components/settings/AccountSettingsSection';
import { ProfilePhotoChooser } from '@/components/settings/ProfilePhotoChooser';
import { ProfileProgressRing } from '@/components/settings/ProfileProgressRing';
import { profileCompletionPercent } from '@/lib/profileCompletion';
import { isValidProfilePhotoIndex, profilePhotoStorageKey } from '@/lib/profilePhotoStorage';
import { Alert } from '@/lib/appAlert';
import { BackButton } from '@/components/BackButton';
import { PanelTabBar } from '@/components/PanelTabBar';
import { GLASS_TAB_BAR_SPACE } from '@/components/GlassTabBar';
import { facultyLabel } from '@/constants/courses';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { usePrefetchRoutes } from '@/lib/usePrefetchRoutes';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Personal Settings aur Edit Profile alag-alag route screens
// hain, Student Profile jaisi hi: Personal Settings par Profile
// Information aur Edit Profile button, Edit par alag edit page.
// Save hote hi wapas Personal Settings, updated information ke
// saath. Ek hi screen me view swap nahi, isliye overlap nahi.
export default function ExpertPersonalSettings({ initialView = 'profile' }: { initialView?: 'profile' | 'edit' } = {}) {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const photoSaveInFlight = useRef(false);

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  useLayoutEffect(() => { currentUserRef.current = currentUserId; }, [currentUserId]);
  const { data: profile, refetch: refetchProfile } = useProfile(currentUserId);
  const updateProfilePicture = useUpdateProfilePicture();
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;
  const view = initialView;
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace((view === 'edit' ? '/expert/personal-settings' : '/expert/expert-setting') as never);
  };
  usePrefetchRoutes(view === 'profile' ? ['/expert/personal-settings-edit'] : []);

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

  const detailRows: { icon: string; label: string; value?: string | number | null }[] = [
    { icon: 'person-outline', label: 'Full Name', value: safeProfile?.name },
    ...(safeProfile?.username
      ? [{ icon: 'at-outline', label: 'Username', value: `@${safeProfile.username}` }]
      : []),
    { icon: 'id-card-outline', label: 'Registration Number', value: safeProfile?.registration_number },
    { icon: 'mail-outline', label: 'Email', value: safeProfile?.email },
    { icon: 'call-outline', label: 'Phone', value: safeProfile?.phone_number },
    ...(facultyLabel(safeProfile?.course)
      ? [{ icon: 'school-outline', label: 'Faculty', value: facultyLabel(safeProfile?.course) }]
      : []),
    { icon: 'chatbubble-ellipses-outline', label: 'Bio', value: safeProfile?.bio?.trim() || 'No bio yet' },
  ];

  return (
    <LinearGradient
      colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations}
      style={styles.container}
    >
      <View style={styles.header}>
        <BackButton onPress={goBack} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{view === 'profile' ? 'Profile' : 'Edit Profile'}</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView removeClippedSubviews={false}
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: GLASS_TAB_BAR_SPACE + keyboardInset }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.settingContainer}>
          {view === 'profile' && (<>
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
              <ProfileProgressRing percent={profileCompletionPercent(safeProfile)}>
                <Image source={profilePics[visibleProfilePhoto]} defaultSource={profilePics[0]} style={styles.profilePic} accessibilityLabel="Profile photo" />
              </ProfileProgressRing>
            </View>

            <TouchableOpacity
              style={[styles.editPhotoBtn, loading && { opacity: 0.6 }]}
              onPress={() => setChoosePicModal(true)}
              disabled={loading}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Edit your profile photo"
              accessibilityState={{ disabled: loading, busy: loading }}
            >
              <Text style={[styles.editPhotoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{loading ? 'Saving...' : 'Edit your profile photo'}</Text>
            </TouchableOpacity>

            <Text style={[styles.profileName, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.name?.trim() || 'Your Profile'}</Text>
            <Text style={styles.profileSub}>{safeProfile?.bio?.trim() || (safeProfile?.username ? `@${safeProfile.username}` : 'Finding my peace')}</Text>

            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => router.push('/expert/personal-settings-edit' as never)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Edit Profile"
            >
              <Text style={[styles.editBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit Profile</Text>
            </TouchableOpacity>

            <View style={styles.infoBox}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="person-circle" size={24} color={'#5B4BC4'} />
                <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Profile Information</Text>
              </View>
              {detailRows.map((row) => (
                <View key={row.label} style={styles.infoRow}>
                  <View style={styles.statIcon}>
                    <Ionicons name={row.icon as never} size={22} color={'#5B4BC4'} />
                  </View>
                  <View style={styles.statContent}>
                    <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{row.label}</Text>
                    <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{row.value ?? '—'}</Text>
                  </View>
                </View>
              ))}
            </View>
          </>)}

          {view === 'edit' && (<>
            <TouchableOpacity onPress={() => setChoosePicModal(true)} style={{ alignItems: 'center' }}
              accessibilityRole="button" accessibilityLabel="Change Photo">
              <ProfileProgressRing percent={profileCompletionPercent(safeProfile)} size={120}>
                <Image source={profilePics[visibleProfilePhoto]} defaultSource={profilePics[0]} style={styles.editPic} accessibilityLabel="Profile photo" />
              </ProfileProgressRing>
            </TouchableOpacity>
            <View style={{ width: '100%', marginTop: 18 }}>
              <Text style={[styles.editLab, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Full Name</Text>
              <View style={styles.darkPill}><Text style={[styles.darkPillText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{safeProfile?.name ?? '—'}</Text></View>
              <AccountSettingsSection
                profile={safeProfile}
                userId={currentUserId}
                section="edit"
                onSaved={async () => {
                  // Save confirm ho gaya: taaza profile lekar
                  // wapas Personal Settings, updated info dikhe.
                  try { await refetchProfile(); } catch { /* cache me saved row hai */ }
                  goBack();
                }}
              />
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
  headerTitle: {
    color: '#171233',
    fontSize: 24,
    fontWeight: '800',
    flex: 1,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: GLASS_TAB_BAR_SPACE,
  },
  settingContainer: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: 24,
    paddingHorizontal: 24,
    width: '100%',
  },
  profilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  editBtn: {
    width: '100%',
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5B4BC4',
    borderRadius: 29,
    paddingVertical: 12,
    paddingHorizontal: 24,
    marginBottom: 0,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  editPhotoBtn: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#F7F0FE',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#5B4BC4',
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginBottom: 30,
    shadowColor: '#8B7AC8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 3.84,
    elevation: 5,
  },
  editPhotoText: {
    color: '#5B4BC4',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  profileName: { fontSize: 26, fontWeight: '800', color: '#171233', textAlign: 'center', paddingHorizontal: 16 },
  profileSub: { fontSize: 15, color: '#4B4560', textAlign: 'center', marginTop: 6, marginBottom: 22, paddingHorizontal: 16 },
  editPic: { width: 120, height: 120, borderRadius: 60, borderWidth: 2, borderColor: '#171233' },
  editLab: { fontSize: 13, fontWeight: '600', color: '#4B4560', marginBottom: 6 },
  darkPill: { backgroundColor: '#EFE9FB', borderRadius: 26, borderWidth: 1, borderColor: '#E7E0F5', minHeight: 56, justifyContent: 'center', paddingHorizontal: 22, paddingVertical: 10, marginBottom: 14 },
  darkPillText: { color: '#171233', fontSize: 15 },
  cancelBtn: { minHeight: 54, borderRadius: 27, borderWidth: 1.5, borderColor: '#D5DEF5', backgroundColor: '#F7F0FE', alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  cancelText: { fontSize: 15, fontWeight: '700', color: '#4B4560' },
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
    marginTop: 20,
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
    fontSize: 20,
    fontWeight: 'bold',
    marginLeft: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E7E0F5',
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
    minWidth: 0,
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
});

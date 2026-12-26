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

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Personal Settings page (Admin jaisa): bahar wale button par DP,
// is page par Edit button aur user details. Edit dabane par profile
// photo aur details edit hongi.
export default function ExpertPersonalSettings() {
  const keyboardInset = useKeyboardComposerInset();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [photoOwnerId, setPhotoOwnerId] = useState<string | null>(null);
  const [choosePicModal, setChoosePicModal] = useState(false);
  const photoSaveInFlight = useRef(false);

  const { session } = useAuth();
  const currentUserId = session?.user.id ?? null;
  const currentUserRef = useRef(currentUserId);
  useLayoutEffect(() => { currentUserRef.current = currentUserId; }, [currentUserId]);
  const { data: profile } = useProfile(currentUserId);
  const updateProfilePicture = useUpdateProfilePicture();
  const safeProfile = profile?.id === currentUserId ? profile : null;
  const visibleProfilePhoto = photoOwnerId === currentUserId && safeProfile
    ? selectedProfilePic : 0;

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
    { icon: 'id-card-outline', label: 'Registration ID', value: safeProfile?.registration_number },
    { icon: 'mail-outline', label: 'Email', value: safeProfile?.email },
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
        <BackButton onPress={() => router.back()} accessibilityLabel="Go back" />
        <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>Personal Settings</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView removeClippedSubviews={false}
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: GLASS_TAB_BAR_SPACE + keyboardInset }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.settingContainer}>
          <View style={{ alignItems: 'center', marginBottom: 16 }}>
            <ProfileProgressRing percent={profileCompletionPercent(safeProfile)}>
              <Image source={profilePics[visibleProfilePhoto]} defaultSource={profilePics[0]} style={styles.profilePic} accessibilityLabel="Profile photo" />
            </ProfileProgressRing>
          </View>

          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => setEditing((v) => !v)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Edit"
            accessibilityState={{ expanded: editing }}
          >
            <Ionicons name="pencil-outline" size={20} color="#FFFFFF" />
            <Text style={[styles.editBtnText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Edit</Text>
          </TouchableOpacity>

          {editing && (
            <View style={styles.editBox}>
              <TouchableOpacity style={[styles.editPhotoBtn, loading && { opacity: 0.6 }]} onPress={() => setChoosePicModal(true)} disabled={loading} accessibilityState={{ disabled: loading, busy: loading }}>
                <Text style={[styles.editPhotoText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{loading ? 'Saving...' : 'Edit your profile photo'}</Text>
              </TouchableOpacity>
              <AccountSettingsSection profile={safeProfile} userId={currentUserId} section="edit" />
            </View>
          )}

          <View style={styles.infoBox}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="person-circle" size={24} color={'#5B4BC4'} />
              <Text style={[styles.sectionTitle, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Expert Information</Text>
            </View>
            {detailRows.map((row) => (
              <View key={row.label} style={styles.infoRow}>
                <View style={styles.statIcon}>
                  <Ionicons name={row.icon as never} size={22} color={'#5B4BC4'} />
                </View>
                <View style={styles.statContent}>
                  <Text style={[styles.infoLabel, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{row.label}</Text>
                  <Text style={[styles.infoValue, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{row.value}</Text>
                </View>
              </View>
            ))}
          </View>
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
    fontSize: 20,
    fontWeight: 'bold',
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
    padding: 20,
  },
  profilePic: {
    width: '100%',
    height: '100%',
    borderRadius: 65,
    resizeMode: 'cover',
  },
  editBtn: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#5B4BC4',
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 24,
    marginBottom: 20,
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
  editBox: {
    marginBottom: 20,
  },
  editPhotoBtn: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#5B4BC4',
    borderRadius: 24,
    paddingVertical: 10,
    paddingHorizontal: 24,
    marginBottom: 16,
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
});

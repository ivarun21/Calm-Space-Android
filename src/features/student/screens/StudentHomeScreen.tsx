import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/constants/Colors';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import PeerScreen from './PeerScreen';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { ToolkitModal } from '@/components/student/ToolkitModal';
import { AnnouncementsCard } from '@/components/student/AnnouncementsCard';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { profilePics } from '@/constants/ProfilePhotos';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import SmoothFadeIn from '@/components/SmoothFadeIn';
import showAppAlert from '@/lib/appAlert';

// Home design (Varun screenshot 18 Dec): pale lavender, blue check-in
// card, purple Breathe, pink Reflect, lavender Create, dark pill tabs.
const C = {
  bgTop: '#FCFAFF', bgBottom: '#F4ECFB', ink: '#111318', sub: '#3D4452',
  checkin: '#D6DDFA', breathe: '#DDABF4', reflect: '#E9A5B4',
  create: '#D4C7E3', tabBar: '#2E3643', tabActive: '#3B82C4', tabIdle: '#7C8798',
};

const HEADER_TOP_PADDING = Math.max(40, (StatusBar.currentHeight ?? 0) + 20);
const TAB_SPACE = 110;

// Five faces in the design, mapped to existing mood values so slot
// logic, calendar and history stay exactly as before.
const FACES = [
  { emoji: '😡', label: 'Angry', circle: '#F6D5D5' },
  { emoji: '😔', label: 'Sad', circle: '#F7E3D3' },
  { emoji: '😐', label: 'Neutral', circle: '#F7F0D3' },
  { emoji: '🙂', label: 'Good', circle: '#DCE8D8' },
  { emoji: '😄', label: 'Happy', circle: '#D3E2F7' },
];

function getGreeting(userName?: string) {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : hour < 21 ? 'Good Evening' : 'Good Night';
  const first = userName?.trim().split(/\s+/)[0];
  return first ? `${greeting}, ${first}` : greeting;
}

export default function StudentHome() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ registration: string; tab?: string }>();
  const [activeTab, setActiveTab] = useState('home');
  React.useEffect(() => {
    if (params.tab && ['home', 'mood', 'peer'].includes(params.tab)) setActiveTab(params.tab);
  }, [params.tab]);
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [showToolkitPage, setShowToolkitPage] = useState(false);
  const [savingFace, setSavingFace] = useState<string | null>(null);

  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { data: profile } = useProfile(session?.user.id);
  const {
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry, dismissMoodPrompt
  } = useMoodTracking(session?.user.id, profile?.type);
  const router = useRouter();

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => router.push({ pathname: '/student/chat', params: { participantId: senderId } }),
      onMoodTap: () => { void (async () => { if (await checkForMoodPrompt()) setMoodModalVisible(true); })(); },
    });

  useEffect(() => {
    void (async () => { if (await checkForMoodPrompt()) setMoodModalVisible(true); })();
  }, [checkForMoodPrompt]);

  useFocusEffect(useCallback(() => {
    if (profile?.profile_picture_index !== undefined) setSelectedProfilePic(profile.profile_picture_index);
  }, [profile]));

  const handleSelectMood = async (mood: string, note?: string) => saveMood(mood, note ?? '');

  const tapFace = async (face: typeof FACES[number]) => {
    if (savingFace) return;
    setSavingFace(face.emoji);
    try {
      const ok = await saveMood(face.emoji, '');
      if (ok) showAppAlert.alert('Saved', `Mood saved: ${face.label}`);
    } finally { setSavingFace(null); }
  };

  const settingsRoute = params.registration ? `/student/student-setting?registration=${params.registration}` : '/student/student-setting';
  const messagesRoute = params.registration ? `/student/message?registration=${params.registration}` : '/student/message';

  return (
    <LinearGradient colors={[C.bgTop, C.bgBottom]} style={{ flex: 1 }}>
      <SmoothFadeIn key={activeTab} style={{ flex: 1 }}>
        {activeTab === 'home' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: HEADER_TOP_PADDING, paddingHorizontal: 22, paddingBottom: TAB_SPACE }} showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, minWidth: 0, paddingRight: 12 }}>
                <Text style={{ color: C.ink, fontSize: 30, fontWeight: '800' }} numberOfLines={2}>{getGreeting(profile?.name)}</Text>
                <Text style={{ color: C.sub, fontSize: 16, marginTop: 6 }}>Take a moment for yourself.</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Profile and settings" onPress={() => router.push(settingsRoute as never)}>
                <Image source={profilePics[selectedProfilePic] ?? profilePics[0]} style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: '#8B7A63' }} />
              </TouchableOpacity>
            </View>

            <View style={{ backgroundColor: C.checkin, borderRadius: 34, padding: 22, marginTop: 26 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="heart-outline" size={22} color="#2E6BD8" />
                <Text style={{ color: C.ink, fontSize: 20, fontWeight: '800' }}>Daily Check-in</Text>
              </View>
              <Text style={{ color: C.ink, fontSize: 16, marginTop: 16 }}>How is your heart feeling right now?</Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 18 }}>
                {FACES.map((face) => (
                  <TouchableOpacity key={face.label} accessibilityRole="button" accessibilityLabel={`Save ${face.label} mood`}
                    disabled={!!savingFace} onPress={() => void tapFace(face)}
                    style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: face.circle, alignItems: 'center', justifyContent: 'center', opacity: savingFace && savingFace !== face.emoji ? 0.5 : 1 }}>
                    <Text style={{ fontSize: 26 }}>{face.emoji}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <Text style={{ color: C.ink, fontSize: 24, fontWeight: '800', marginTop: 30, marginBottom: 16 }}>Your Space</Text>

            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Breathe, 4-7-8 technique, 5 minutes"
              onPress={() => router.push('/student/toolkit-breathing' as never)}
              style={{ backgroundColor: C.breathe, borderRadius: 36, padding: 24, minHeight: 150, justifyContent: 'flex-end' }}>
              <Ionicons name="leaf-outline" size={36} color={C.ink} style={{ marginBottom: 14 }} />
              <Text style={{ color: C.ink, fontSize: 24, fontWeight: '800' }}>Breathe</Text>
              <Text style={{ color: C.ink, fontSize: 15, marginTop: 4 }}>4-7-8 Technique • 5 min</Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 16, marginTop: 18 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Reflect, daily gratitude"
                onPress={() => router.push('/student/three-minute-gratitude' as never)}
                style={{ flex: 1, backgroundColor: C.reflect, borderRadius: 32, padding: 20, minHeight: 140, justifyContent: 'flex-end' }}>
                <Ionicons name="book-outline" size={28} color={C.ink} style={{ marginBottom: 12 }} />
                <Text style={{ color: C.ink, fontSize: 21, fontWeight: '800' }}>Reflect</Text>
                <Text style={{ color: C.ink, fontSize: 14, marginTop: 3 }}>Daily Gratitude</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Create, free canvas"
                onPress={() => router.push('/student/doodle' as never)}
                style={{ flex: 1, backgroundColor: C.create, borderRadius: 32, padding: 20, minHeight: 140, justifyContent: 'flex-end' }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                  <Ionicons name="color-palette-outline" size={24} color="#5B4A7A" />
                </View>
                <Text style={{ color: C.ink, fontSize: 21, fontWeight: '800' }}>Create</Text>
                <Text style={{ color: C.ink, fontSize: 14, marginTop: 3 }}>Free Canvas</Text>
              </TouchableOpacity>
            </View>

            {/* Existing features not in the design stay reachable below
                until Varun decides their final place. */}
            <Text style={{ color: C.ink, fontSize: 20, fontWeight: '800', marginTop: 30, marginBottom: 12 }}>More</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <HomeButton icon={require('@/assets/images/self help tool kit.png')} label="Toolkit" onPress={() => setShowToolkitPage(true)} />
              <HomeButton icon={require('@/assets/images/calmcampanion.png')} label="CALM Support" onPress={() => router.push('/student/student-calm')} />
              <HomeButton icon={require('@/assets/images/community.png')} label="Community" onPress={() => router.push('/student/buddy-connect')} />
              <HomeButton icon={require('@/assets/images/journal.png')} label="Journal" onPress={() => router.push('/student/journal')} />
              <HomeButton icon={require('@/assets/images/supportself.png')} label="Support" onPress={() => router.push('/student/support')} />
              <HomeButton icon={require('@/assets/images/message.png')} label="Messages" badge={unreadMessages} onPress={() => router.push(messagesRoute as never)} />
            </View>
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 4 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="SOS emergency" onPress={() => router.push('/student/emergency')}
                style={{ flex: 1, backgroundColor: '#F6D5D5', borderRadius: 24, padding: 16, alignItems: 'center' }}>
                <Ionicons name="alert-circle" size={26} color="#B3261E" />
                <Text style={{ color: C.ink, fontWeight: '800', marginTop: 6 }}>SOS</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Learning" onPress={() => router.push('/student/learning' as never)}
                style={{ flex: 1, backgroundColor: '#DCE8D8', borderRadius: 24, padding: 16, alignItems: 'center' }}>
                <Ionicons name="school-outline" size={26} color="#3F6B3A" />
                <Text style={{ color: C.ink, fontWeight: '800', marginTop: 6 }}>Learning</Text>
              </TouchableOpacity>
              {profile?.type === 'PEER' && (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Peer" onPress={() => setActiveTab('peer')}
                  style={{ flex: 1, backgroundColor: C.create, borderRadius: 24, padding: 16, alignItems: 'center' }}>
                  <Ionicons name="people" size={26} color="#5B4A7A" />
                  <Text style={{ color: C.ink, fontWeight: '800', marginTop: 6 }}>Peer</Text>
                </TouchableOpacity>
              )}
            </View>
            <AnnouncementsCard profileType={profile?.type} />
          </ScrollView>
        )}

        {activeTab === 'mood' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, paddingBottom: TAB_SPACE }}>
            <MoodCalendar moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
          </ScrollView>
        )}
        {activeTab === 'peer' && profile?.type === 'PEER' && <PeerScreen />}
      </SmoothFadeIn>

      {/* Dark pill tab bar from the design */}
      <View style={{ position: 'absolute', left: 18, right: 18, bottom: Math.max(insets.bottom, 14), backgroundColor: C.tabBar, borderRadius: 40, flexDirection: 'row', paddingVertical: 12, paddingHorizontal: 8, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
        {[
          { key: 'home', label: 'Home', icon: 'home-outline' as const, onPress: () => setActiveTab('home') },
          { key: 'mood', label: 'Stats', icon: 'bar-chart' as const, onPress: () => setActiveTab('mood') },
          { key: 'community', label: 'Community', icon: 'people' as const, onPress: () => router.push('/student/buddy-connect') },
          { key: 'setting', label: 'Settings', icon: 'settings-outline' as const, onPress: () => router.push(settingsRoute as never) },
        ].map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity key={tab.key} accessibilityRole="button" accessibilityLabel={tab.label} accessibilityState={{ selected: active }}
              onPress={tab.onPress} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
              {/* Plain icon only, no circle background (design) */}
              <Ionicons name={tab.icon} size={23} color={active ? C.tabActive : C.tabIdle} />
              <Text style={{ fontSize: 12, fontWeight: active ? '700' : '500', color: active ? C.tabActive : C.tabIdle }}>{tab.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <MoodCheckInModal visible={moodModalVisible} onClose={() => setMoodModalVisible(false)}
        onSkip={() => { void dismissMoodPrompt(); }} onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Student'} currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress} missedPromptsQueue={missedPromptsQueue}
        onUndoMood={deleteMoodEntry} onUpdateMoodNote={updateMoodEntry}
        onOpenToolkit={() => setShowToolkitPage(true)} onOpenSupport={() => router.push('/student/support')} />
      <ToolkitModal visible={showToolkitPage} onClose={() => setShowToolkitPage(false)} registration={params.registration} />
      <PermissionRationaleModal isVisible={isRationaleVisible} onConfirm={() => { void confirmRationale(); }}
        onCancel={cancelRationale} title="Notifications"
        description="Calm Space sends notifications only for session reminders, new messages and mood check-ins. You can turn them off anytime in your phone settings."
        iconName="notifications" buttonText="Enable" />
    </LinearGradient>
  );
}

const HomeButton: React.FC<{ icon: any; label: string; onPress: () => void; badge?: number }> = ({ icon, label, onPress, badge }) => (
  <TouchableOpacity accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} unread messages` : label}
    style={{ width: '48%', minHeight: 112, paddingVertical: 14, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 14, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: Colors.accentLight }}
    onPress={onPress}>
    <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: Colors.accentLight, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
      <Image source={icon} style={{ width: 46, height: 46 }} />
      <UnreadBadge count={badge ?? 0} />
    </View>
    <Text style={{ color: C.ink, fontSize: 14, fontWeight: '700', textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </TouchableOpacity>
);

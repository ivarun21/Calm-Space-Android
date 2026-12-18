import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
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
import { facultyProfilePictureIndex, isValidProfilePhotoIndex } from '@/lib/profilePhotoStorage';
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
const TAB_SPACE = 92;

// Five faces in the design, mapped to existing mood values so slot
// logic, calendar and history stay exactly as before.
const FACES = [
  { emoji: '😡', label: 'Angry', circle: '#F6D5D5', stroke: '#F08A8A', kind: 'angry' },
  { emoji: '😔', label: 'Sad', circle: '#F7E3D3', stroke: '#F2B183', kind: 'sad' },
  { emoji: '😐', label: 'Neutral', circle: '#F7F0D3', stroke: '#EBCB6B', kind: 'neutral' },
  { emoji: '🙂', label: 'Good', circle: '#DCE8D8', stroke: '#8FB573', kind: 'good' },
  { emoji: '😄', label: 'Happy', circle: '#D3E2F7', stroke: '#4A90D9', kind: 'happy' },
];

function getGreeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : hour < 21 ? 'Good Evening' : 'Good Night';
}

export default function StudentHome() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ registration: string; tab?: string }>();
  const [activeTab, setActiveTab] = useState('home');
  React.useEffect(() => {
    if (params.tab && ['home', 'mood', 'peer'].includes(params.tab)) setActiveTab(params.tab);
  }, [params.tab]);
  const [moodModalVisible, setMoodModalVisible] = useState(false);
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

  // Top-right gola: user's chosen nayi profile pic (pic1-20);
  // faculty wali default jab tak chosen nahi hai.
  const selectedProfilePic = isValidProfilePhotoIndex(profile?.profile_picture_index, profilePics.length)
    ? profile.profile_picture_index
    : facultyProfilePictureIndex(profile?.course, null, profilePics.length);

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
                <Text style={{ color: C.ink, fontSize: 30, fontWeight: '800' }} numberOfLines={2}>{getGreeting()}{profile?.name ? `, ${profile.name.trim().split(/\s+/)[0]}` : ''}</Text>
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
                    <MoodFace kind={face.kind} stroke={face.stroke} />
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <Text style={{ color: C.ink, fontSize: 24, fontWeight: '800', marginTop: 30, marginBottom: 16 }}>Your Space</Text>

            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Breathe, 4-7-8 technique, 5 minutes"
              onPress={() => router.push('/student/toolkit-breathing' as never)}
              style={{ backgroundColor: C.breathe, borderRadius: 36, padding: 24, minHeight: 150, justifyContent: 'flex-end' }}>
              <View style={{ marginBottom: 14 }}><BreatheIcon /></View>
              <Text style={{ color: C.ink, fontSize: 24, fontWeight: '800' }}>Breathe</Text>
              <Text style={{ color: C.ink, fontSize: 15, marginTop: 4 }}>4-7-8 Technique • 5 min</Text>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 16, marginTop: 18 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Reflect, daily gratitude journal"
                onPress={() => router.push('/student/journal' as never)}
                style={{ flex: 1, backgroundColor: C.reflect, borderRadius: 32, padding: 20, minHeight: 140, justifyContent: 'flex-end' }}>
                <View style={{ marginBottom: 12 }}><JournalIcon /></View>
                <Text style={{ color: C.ink, fontSize: 21, fontWeight: '800' }}>Reflect</Text>
                <Text style={{ color: C.ink, fontSize: 14, marginTop: 3 }}>Daily Gratitude</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Create, free canvas"
                onPress={() => router.push('/student/doodle' as never)}
                style={{ flex: 1, backgroundColor: C.create, borderRadius: 32, padding: 20, minHeight: 140, justifyContent: 'flex-end' }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center', marginBottom: 10 }}>
                  <CreateIcon />
                </View>
                <Text style={{ color: C.ink, fontSize: 21, fontWeight: '800' }}>Create</Text>
                <Text style={{ color: C.ink, fontSize: 14, marginTop: 3 }}>Free Canvas</Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 18 }}>
              <HomeButton icon={require('@/assets/images/self help tool kit.png')} label="Toolkit" onPress={() => setShowToolkitPage(true)} />
              <HomeButton icon={require('@/assets/images/calmcampanion.png')} label="CALM Support" onPress={() => router.push('/student/student-calm')} />
              <HomeButton icon={require('@/assets/images/supportself.png')} label="Support" onPress={() => router.push('/student/support')} />
              <HomeButton icon={require('@/assets/images/message.png')} label="Messages" badge={unreadMessages} onPress={() => router.push(messagesRoute as never)} />
            </View>
            {profile?.type === 'PEER' && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Peer" onPress={() => setActiveTab('peer')}
                style={{ backgroundColor: C.create, borderRadius: 24, padding: 16, alignItems: 'center', marginTop: 4 }}>
                <Ionicons name="people" size={26} color="#5B4A7A" />
                <Text style={{ color: C.ink, fontWeight: '800', marginTop: 6 }}>Peer</Text>
              </TouchableOpacity>
            )}
            {/* Announcements: home page ke sabse neeche (Varun) */}
            <View style={{ marginTop: 12 }}>
              <AnnouncementsCard profileType={profile?.type} />
            </View>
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
      <View style={{ position: 'absolute', left: 18, right: 18, bottom: Math.max(insets.bottom, 14), backgroundColor: C.tabBar, borderRadius: 32, flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 8, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 }}>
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
              <Ionicons name={tab.icon} size={19} color={active ? C.tabActive : C.tabIdle} />
              <Text style={{ fontSize: 10, fontWeight: active ? '700' : '500', color: active ? C.tabActive : C.tabIdle }}>{tab.label}</Text>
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


// Line icons traced in the style of Varun's screenshot.
const MoodFace: React.FC<{ kind: string; stroke: string }> = ({ kind, stroke }) => (
  <Svg width={30} height={30} viewBox="0 0 30 30">
    <Circle cx="15" cy="15" r="10" fill="none" stroke={stroke} strokeWidth="2" />
    {kind === 'angry' ? (
      <>
        {/* Gusse wali bhavein, X nahi */}
        <Path d="M8.5 10.5l4 2M21.5 10.5l-4 2" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        <Circle cx="11" cy="15" r="1.4" fill={stroke} />
        <Circle cx="19" cy="15" r="1.4" fill={stroke} />
        <Path d="M10.5 21.5c1.5-1.8 7.5-1.8 9 0" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
      </>
    ) : (
      <>
        <Circle cx="11" cy="13" r="1.4" fill={stroke} />
        <Circle cx="19" cy="13" r="1.4" fill={stroke} />
        <Path d={kind === 'sad' ? 'M10.5 21c1.5-1.8 7.5-1.8 9 0' : kind === 'neutral' ? 'M11 19.5h8' : kind === 'happy' ? 'M9.5 17.5c1.8 3.2 9.2 3.2 11 0' : 'M11 18c1.5 2 6.5 2 8 0'} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
      </>
    )}
  </Svg>
);

const BreatheIcon: React.FC = () => (
  <Svg width={42} height={42} viewBox="0 0 48 48">
    <Path d="M4 14h7M6 19h6" stroke={C.ink} strokeWidth="2" strokeLinecap="round" />
    <Path d="M24 6c-3 0-5 2.4-5 6v7c-4 1-7 5-7 11v5c0 3 2 5 5 5 4 0 7-3 7-8V19" fill="none" stroke={C.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M24 6c3 0 5 2.4 5 6v7c4 1 7 5 7 11v5c0 3-2 5-5 5-4 0-7-3-7-8V19" fill="none" stroke={C.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M24 19v13M18 31c1.5 1 3 1 4.5 0M30 31c-1.5 1-3 1-4.5 0" fill="none" stroke={C.ink} strokeWidth="1.8" strokeLinecap="round" />
  </Svg>
);

const JournalIcon: React.FC = () => (
  <Svg width={30} height={34} viewBox="0 0 30 34">
    <Rect x="5" y="3" width="19" height="28" rx="3" fill="none" stroke={C.ink} strokeWidth="2" />
    <Path d="M9 3v28M18 3v7l-2.5-2L13 10V3" fill="none" stroke={C.ink} strokeWidth="1.8" strokeLinejoin="round" />
  </Svg>
);

const CreateIcon: React.FC = () => (
  <Svg width={28} height={28} viewBox="0 0 32 32">
    <Path d="M16 4a12 12 0 1 0 0 24c2 0 2.5-1.6 2.5-3s.8-2.5 3-2.5H24a5 5 0 0 0 4-6C26.5 8 22 4 16 4Z" fill="none" stroke="#5B4A7A" strokeWidth="2" strokeLinejoin="round" />
    <Circle cx="11" cy="11" r="2" fill="#5B4A7A" />
    <Circle cx="19" cy="9" r="2" fill="#5B4A7A" />
    <Circle cx="10" cy="19" r="2" fill="#5B4A7A" />
  </Svg>
);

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

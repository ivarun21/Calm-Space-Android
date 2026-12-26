import { topSafePadding } from '@/lib/topSafePadding';
import { ScreenHeader } from '@/components/ScreenHeader';
import {useLocalSearchParams, useRouter} from 'expo-router';
import { getGreeting, timeOfDayIcon } from '@/lib/greeting';
import React, { useEffect, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { LinearGradient } from 'expo-linear-gradient';
import { GlassTabBar } from '@/components/GlassTabBar';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/constants/Colors';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import PeerScreen from './PeerScreen';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { MoodIcon, moodKindForLabel } from '@/components/student/MoodIcon';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { ToolkitModal } from '@/components/student/ToolkitModal';
import { AnnouncementsCard } from '@/components/student/AnnouncementsCard';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { currentMoodSlot, getLocalDateKey, moodSlotForEntryTime } from '@/lib/moodSafety';
import { areEntryGatesClear } from '@/lib/entryGates';
import { useEntryGatesClear } from '@/hooks/useEntryGatesClear';
import { profilePics } from '@/constants/ProfilePhotos';
import { facultyProfilePictureIndex, isValidProfilePhotoIndex } from '@/lib/profilePhotoStorage';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { useCommunityBadge } from '@/lib/useCommunityBadge';
import SmoothFadeIn from '@/components/SmoothFadeIn';
import { KeepAliveTab } from '@/components/KeepAliveTab';
import { usePrefetchRoutes } from '@/lib/usePrefetchRoutes';
import showAppAlert from '@/lib/appAlert';
import { isLowMood } from '@/lib/moodInsights';
import { moodRecommendation } from '@/lib/moodRecommendation';
import { AutoRetry } from '@/components/AutoRetry';

// Home design (Varun screenshot 19 Dec "Evening Calm"): pale pink-lavender
// gradient, white check-in card, lavender Breathe, pink Journal,
// light-blue Create, light pill tabs. Colours sampled from the image.
const C = {
  bgTop: '#FDF7FF', bgBottom: '#F1E7FA', ink: '#171233', sub: '#4B4560',
  checkin: '#FFFFFF', breathe: '#EFE9FB', breatheBorder: '#D9CFF5',
  journal: '#FBDCE6', journalInk: '#9D174D', create: '#E3EAFB',
  tabBar: '#F6F4FD', tabActive: '#2E6BD8', tabIdle: '#6E6A85',
  streakBg: '#FDEBD7', streakInk: '#C2610C', todayBg: '#E7E4FB', todayInk: '#5B4BC4',
};

const TAB_SPACE = 92;

// Five faces in the design, mapped to existing mood values so slot
// logic, calendar and history stay exactly as before.
// New design labels, same saved mood values as before:
// Stressed=Angry, Restless=Sad, Neutral=Neutral, Calm=Good, Joyful=Happy.
const FACES = [
  { emoji: '😡', label: 'Stressed', circle: '#FBD9D5', stroke: '#E05252', kind: 'angry' },
  { emoji: '😔', label: 'Restless', circle: '#FBE3C8', stroke: '#E08A2E', kind: 'sad' },
  { emoji: '😐', label: 'Neutral', circle: '#F7EBC0', stroke: '#C9A227', kind: 'neutral' },
  { emoji: '🙂', label: 'Calm', circle: '#CDEED3', stroke: '#2E9E4F', kind: 'good' },
  { emoji: '😄', label: 'Joyful', circle: '#CFE2FB', stroke: '#3B7DD8', kind: 'happy' },
];

function todayLabel() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

// Real check-in streak from mood entries: consecutive days ending
// today (or yesterday if today is not saved yet). Never faked.
function moodStreak(daily: Record<string, unknown[]>) {
  const has = (d: Date) => (daily[getLocalDateKey(d)]?.length ?? 0) > 0;
  const cursor = new Date();
  if (!has(cursor)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (has(cursor)) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
  return streak;
}

export default function StudentHome() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ registration: string; tab?: string }>();
  const [activeTab, setActiveTab] = useState(() =>
    params.tab && ['home', 'mood', 'peer'].includes(params.tab) ? params.tab : 'home');
  usePrefetchRoutes(['/student/buddy-connect', '/student/student-setting', '/student/message', '/student/journal', '/student/toolkit-breathing', '/student/support']);
  // Route param se tab badle to render me hi badlo, effect ka wait nahi.
  const [prevTabParam, setPrevTabParam] = useState(params.tab);
  if (prevTabParam !== params.tab) {
    setPrevTabParam(params.tab);
    if (params.tab && ['home', 'mood', 'peer'].includes(params.tab)) {
      setActiveTab(params.tab);
    }
  }
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [showToolkitPage, setShowToolkitPage] = useState(false);
  const [savingFace, setSavingFace] = useState<string | null>(null);

  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { communityBadge, markCommunitySeen } = useCommunityBadge(session?.user.id);
  const { data: profile, isError: isProfileError, refetch: refetchProfile } = useProfile(session?.user.id);
  const entryGatesClear = useEntryGatesClear(session?.user.id);
  const homeReadyForMood = entryGatesClear && !!profile && profile.id === session?.user.id;
  const {
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry, dismissMoodPrompt,
    isMoodQueryError, loadMoodData
  } = useMoodTracking(session?.user.id, profile?.type);
  const router = useRouter();

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => router.push({ pathname: '/student/chat', params: { participantId: senderId } }),
      onMoodTap: () => { if (!areEntryGatesClear(session?.user.id)) return; void (async () => { if (await checkForMoodPrompt()) setMoodModalVisible(true); })(); },
      onEventTap: (type) => {
        if (type === 'booking') router.push('/student/student-calm');
        else if (type === 'community_post') { markCommunitySeen(); router.push('/student/buddy-connect'); }
        else setActiveTab('home');
      },
    });

  // Register ke baad pehle PIN, phir details, phir Home proper
  // load ho, uske baad hi mood apne aap aaye (Varun, 26 Dec 2026).
  useEffect(() => {
    if (!homeReadyForMood) {
      setMoodModalVisible(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        if (alive && await checkForMoodPrompt()) setMoodModalVisible(true);
      })();
    }, 600);
    return () => { alive = false; clearTimeout(timer); };
  }, [checkForMoodPrompt, homeReadyForMood]);

  // App khula rahe to agla mood slot aate hi poochho. Din me sirf
  // chhe slot hain, har slot ek hi baar, duplicate nahi.
  useEffect(() => {
    if (!homeReadyForMood) return;
    const timer = setInterval(() => {
      if (!moodModalVisible && areEntryGatesClear(session?.user.id)) {
        void (async () => {
          if (await checkForMoodPrompt()) setMoodModalVisible(true);
        })();
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [checkForMoodPrompt, moodModalVisible, homeReadyForMood, session?.user.id]);

  // Top-right gola: user's chosen nayi profile pic (pic1-20);
  // faculty wali default jab tak chosen nahi hai.
  const selectedProfilePic = isValidProfilePhotoIndex(profile?.profile_picture_index, profilePics.length)
    ? profile.profile_picture_index
    : facultyProfilePictureIndex(profile?.course, null, profilePics.length);

  // Bura mood select hote hi ek chhota suggestion, ek-tap raste ke
  // saath: breathing, peer se connect, ya journal. Ek baar me ek hi.
  const showLowMoodHelp = (emoji: string) => {
    const tip = moodRecommendation(emoji);
    showAppAlert.alert(tip.title, tip.suggestion, [
      { text: 'Breathing', onPress: () => router.push('/student/toolkit-breathing' as never) },
      { text: 'Talk to a peer', onPress: () => router.push('/student/student-calm' as never) },
      { text: 'Write journal', onPress: () => router.push('/student/journal' as never) },
      { text: 'Later', style: 'cancel' },
    ]);
  };

  const handleSelectMood = async (mood: string, note?: string) => {
    const ok = await saveMood(mood, note ?? '');
    if (ok && isLowMood(mood)) showLowMoodHelp(mood);
    return ok;
  };

  // Which face is already saved: the current slot's entry inside
  // check-in hours, otherwise today's latest unscheduled entry.
  const [justSavedFace, setJustSavedFace] = useState<{ emoji: string; key: string; time: string } | null>(null);
  // Mood save ho jaye to box me sirf saved mood dikhta hai, faces
  // dobara nahi. Change dabane par hi faces khulte hain.
  const [changingMood, setChangingMood] = useState(false);
  const todayEntries = dailyMoodEntries[getLocalDateKey()] ?? [];
  const activeSlot = currentMoodSlot();
  const savedEntry = activeSlot
    ? todayEntries.find((e: any) => e.scheduleKey === activeSlot.scheduleKey)
    : [...todayEntries].reverse().find((e: any) => !e.scheduleKey && !moodSlotForEntryTime(e.time));
  const savedKey = `${getLocalDateKey()}:${activeSlot?.scheduleKey ?? 'unscheduled'}`;
  const savedFaceEmoji = (justSavedFace?.key === savedKey ? justSavedFace.emoji : null) ?? savedEntry?.emoji ?? null;
  const savedFace = FACES.find((f) => f.emoji === savedFaceEmoji);
  const savedTimeRaw = (justSavedFace?.key === savedKey ? justSavedFace.time : null) ?? savedEntry?.time ?? null;
  const savedTime = (() => {
    const parts = String(savedTimeRaw ?? '').split(':');
    const hour = Number(parts[0]);
    if (!Number.isFinite(hour) || parts.length < 2) return null;
    const minute = parts[1].padStart(2, '0');
    const suffix = hour >= 12 ? 'PM' : 'AM';
    return `${hour % 12 === 0 ? 12 : hour % 12}:${minute} ${suffix}`;
  })();
  const streak = moodStreak(dailyMoodEntries);
  // Naya slot aate hi Change wala khula box band, saved wala saaf dikhe.
  const [prevSavedKey, setPrevSavedKey] = useState(savedKey);
  if (prevSavedKey !== savedKey) {
    setPrevSavedKey(savedKey);
    setChangingMood(false);
  }

  const tapFace = async (face: typeof FACES[number]) => {
    if (savingFace) return;
    if (face.emoji === savedFaceEmoji) {
      setChangingMood(false);
      return;
    }
    setSavingFace(face.emoji);
    try {
      const ok = await saveMood(face.emoji, '');
      if (ok) {
        setJustSavedFace({ emoji: face.emoji, key: savedKey, time: new Date().toLocaleTimeString('en-GB', { hour12: false }) });
        setChangingMood(false);
        if (isLowMood(face.emoji)) showLowMoodHelp(face.emoji);
        else showAppAlert.alert('Saved', `Mood saved: ${face.label}`);
      }
    } finally { setSavingFace(null); }
  };

  const { width: screenWidth } = useWindowDimensions();
  // Chhoti screen par mood gole squeeze na hon: jagah ke hisaab se size.
  const moodCircle = Math.max(40, Math.min(52, Math.floor((screenWidth - 44 - 40) / FACES.length) - 4));
  const settingsRoute = params.registration ? `/student/student-setting?registration=${params.registration}` : '/student/student-setting';
  const messagesRoute = params.registration ? `/student/message?registration=${params.registration}` : '/student/message';

  return (
    <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ flex: 1 }}>
      <SmoothFadeIn style={{ flex: 1 }}>
        <KeepAliveTab active={activeTab === 'home'}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 0, paddingHorizontal: 22, paddingBottom: TAB_SPACE }} showsVerticalScrollIndicator={false}>
            <ScreenHeader style={{ marginHorizontal: -22 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                <MaterialCommunityIcons name={timeOfDayIcon().name} size={19} color={timeOfDayIcon().color} />
                <Text style={{ color: C.sub, fontSize: 14, fontWeight: '600', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{todayLabel()}</Text>
              </View>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Profile and settings" onPress={() => router.push(settingsRoute as never)}>
                <Image source={profilePics[selectedProfilePic] ?? profilePics[0]} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#FFFFFF' }} />
              </TouchableOpacity>
            </View>
            {streak >= 2 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: C.streakBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginTop: 8 }}>
                <Ionicons name="flame" size={14} color={C.streakInk} />
                <Text style={{ color: C.streakInk, fontSize: 12, fontWeight: '700' }}>{streak}-Day Streak</Text>
              </View>
            )}
            <Text style={{ color: C.ink, fontSize: 32, fontWeight: '800', marginTop: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{getGreeting()}</Text>
            <Text style={{ color: C.sub, fontSize: 15, marginTop: 6 }}>Take a gentle breath and check in with yourself.</Text>
            </ScreenHeader>

            <View style={{ backgroundColor: C.checkin, borderRadius: 28, padding: 20, marginTop: 22, shadowColor: '#8B7AC8', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="pulse" size={22} color="#5B4BC4" />
                  <Text style={{ color: C.ink, fontSize: 19, fontWeight: '800' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Daily Check-in</Text>
                </View>
                <View style={{ backgroundColor: C.todayBg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}>
                  <Text style={{ color: C.todayInk, fontSize: 12, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Today</Text>
                </View>
              </View>
              {savedFace && !changingMood ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 16, backgroundColor: savedFace.circle, borderRadius: 20, padding: 14 }}>
                  <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: savedFace.stroke }}>
                    <MoodIcon kind={moodKindForLabel(savedFace.label)} size={42} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Ionicons name="checkmark-circle" size={17} color="#2E9E4F" />
                      <Text style={{ color: C.ink, fontSize: 17, fontWeight: '800', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>You feel {savedFace.label}</Text>
                    </View>
                    <Text style={{ color: C.sub, fontSize: 13, fontWeight: '600', marginTop: 3 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>
                      {activeSlot ? `${activeSlot.label.split(' (')[0]} check-in saved` : 'Check-in saved'}{savedTime ? ` • ${savedTime}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel="Change your saved mood"
                    onPress={() => setChangingMood(true)}
                    style={{ backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, minHeight: 36, justifyContent: 'center' }}>
                    <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Change</Text>
                  </TouchableOpacity>
                </View>
              ) : (
              <>
              <Text style={{ color: C.sub, fontSize: 15, marginTop: 14 }}>{changingMood ? 'Pick your new mood' : 'How is your heart feeling right now?'}</Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 }}>
                {FACES.map((face) => {
                  const isSaved = face.emoji === savedFaceEmoji;
                  return (
                  <TouchableOpacity key={face.label} accessibilityRole="button"
                    accessibilityLabel={isSaved ? `${face.label} mood, saved` : `Save ${face.label} mood`}
                    accessibilityState={{ selected: isSaved }}
                    disabled={!!savingFace} onPress={() => void tapFace(face)}
                    style={{ alignItems: 'center', flex: 1, minWidth: 0, opacity: savingFace && savingFace !== face.emoji ? 0.5 : 1 }}>
                    <View style={{ width: moodCircle, height: moodCircle, borderRadius: moodCircle / 2, backgroundColor: face.circle, alignItems: 'center', justifyContent: 'center', borderWidth: isSaved ? 3 : 0, borderColor: face.stroke }}>
                      <MoodIcon kind={moodKindForLabel(face.label)} size={Math.round(moodCircle * 0.73)} />
                    </View>
                    <Text style={{ color: isSaved ? face.stroke : C.sub, fontSize: 11, fontWeight: isSaved ? '800' : '600', marginTop: 6, maxWidth: '100%' }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{face.label}</Text>
                  </TouchableOpacity>
                  );
                })}
              </View>
              {changingMood && savedFace && (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Keep your saved mood"
                  onPress={() => setChangingMood(false)}
                  style={{ alignSelf: 'flex-start', marginTop: 12, minHeight: 36, justifyContent: 'center' }}>
                  <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' }}>Keep {savedFace.label}</Text>
                </TouchableOpacity>
              )}
              </>
              )}
              {isMoodQueryError && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                  <Text style={{ color: C.sub, fontSize: 13, fontWeight: '600' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Could not load your mood.</Text>
                  <AutoRetry onRetry={() => { void loadMoodData(); }} />
                </View>
              )}
            </View>

            <Text style={{ color: C.ink, fontSize: 24, fontWeight: '800', marginTop: 28, marginBottom: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your Space</Text>

            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Breathe, 4-7-8 technique, 5 minutes, start session"
              activeOpacity={0.85} onPress={() => router.push('/student/toolkit-breathing' as never)}
              style={{ backgroundColor: C.breathe, borderWidth: 1, borderColor: C.breatheBorder, borderRadius: 28, padding: 22, minHeight: 168, overflow: 'hidden' }}>
              <View style={{ position: 'absolute', right: 18, top: 24, width: 118, height: 118, borderRadius: 59, backgroundColor: '#E4D8FA', alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: '#D3BDF6', alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#B388F0' }} />
                </View>
              </View>
              <WindIcon />
              <Text style={{ color: C.ink, fontSize: 23, fontWeight: '800', marginTop: 14, paddingRight: 112 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Breathe</Text>
              <Text style={{ color: '#5B4BC4', fontSize: 14, fontWeight: '600', marginTop: 4, paddingRight: 112 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>4-7-8 Technique • 5 min</Text>
              <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginTop: 16 }}>
                <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Session</Text>
                <Ionicons name="arrow-forward" size={14} color="#5B4BC4" />
              </View>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 14, marginTop: 16 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Journal, write your thoughts"
                onPress={() => router.push('/student/journal' as never)}
                style={{ flex: 1, backgroundColor: C.journal, borderRadius: 26, padding: 18, minHeight: 168 }}>
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                  <JournalIcon />
                </View>
                <Text style={{ color: C.journalInk, fontSize: 21, fontWeight: '800', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Journal</Text>
                <Text style={{ color: C.journalInk, fontSize: 13, fontWeight: '600', marginTop: 3 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Write your thoughts</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: '#F6C3D4', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 }}>
                  <Text style={{ color: C.journalInk, fontSize: 11, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Write today</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Create, free canvas, doodle and unwind"
                onPress={() => router.push('/student/doodle' as never)}
                style={{ flex: 1, backgroundColor: C.create, borderRadius: 26, padding: 18, minHeight: 168 }}>
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                  <CreateIcon />
                </View>
                <Text style={{ color: C.ink, fontSize: 21, fontWeight: '800', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Create</Text>
                <Text style={{ color: C.sub, fontSize: 13, fontWeight: '600', marginTop: 3 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Free Canvas</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: '#C9D6F6', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 }}>
                  <Text style={{ color: '#35509E', fontSize: 11, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Doodle & unwind</Text>
                </View>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 18 }}>
              <HomeButton icon="toolkit" label="Toolkit" onPress={() => setShowToolkitPage(true)} />
              <HomeButton icon="calm" label="CALM Support" onPress={() => router.push('/student/student-calm')} />
              <HomeButton icon="support" label="Support" onPress={() => router.push('/student/support')} />
              <HomeButton icon="messages" label="Messages" badge={unreadMessages} onPress={() => router.push(messagesRoute as never)} />
            </View>
            {/* Announcements: home page ke sabse neeche (Varun) */}
            <View style={{ marginTop: 12 }}>
              {isProfileError && !profile ? (
                <View style={{ backgroundColor: '#F7F0FE', borderRadius: 24, borderWidth: 1, borderColor: '#E7E4FB', padding: 16, marginBottom: 16 }}>
                  <Text style={{ color: C.ink, fontSize: 16, fontWeight: 'bold', marginBottom: 6 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Announcements</Text>
                  <Text style={{ color: C.sub }}>Could not load your details, so announcements cannot be shown yet.</Text>
                  <AutoRetry onRetry={() => { void refetchProfile(); }} />
                </View>
              ) : (
                <AnnouncementsCard profileType={profile?.type} />
              )}
            </View>
          </ScrollView>
        </KeepAliveTab>

        <KeepAliveTab active={activeTab === 'mood'}>
          <View style={{ flex: 1 }}>
            <ScreenHeader title="Stats" icon="bar-chart-outline" />
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 16, paddingHorizontal: 16, paddingBottom: TAB_SPACE + Math.max(insets.bottom, 14) }}>
              <MoodCalendar moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
            </ScrollView>
          </View>
        </KeepAliveTab>
        <KeepAliveTab active={activeTab === 'peer'}>{profile?.type === 'PEER' ? <PeerScreen embedded /> : null}</KeepAliveTab>
        {activeTab === 'peer' && !profile && (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
            {isProfileError ? (
              <>
                <Text style={{ color: '#171233', fontSize: 16, textAlign: 'center', marginBottom: 16 }}>
                  Could not load your details. Please try again.
                </Text>
                <AutoRetry onRetry={() => { void refetchProfile(); }} />
              </>
            ) : (
              null
            )}
          </View>
        )}
        {activeTab === 'peer' && profile && profile.type !== 'PEER' && (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
            <Text style={{ color: '#171233', fontSize: 16, textAlign: 'center', marginBottom: 16 }}>
              This section is for Peer Listeners.
            </Text>
            <TouchableOpacity onPress={() => setActiveTab('home')} accessibilityRole="button" accessibilityLabel="Go to Home"
              style={{ backgroundColor: '#5B4BC4', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 25, minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: '#FFFFFF', fontWeight: 'bold' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Go to Home</Text>
            </TouchableOpacity>
          </View>
        )}
      </SmoothFadeIn>

      {/* Shared glass pill tab bar with the sliding bubble, the
          same fixed bar as every other panel. */}
      <GlassTabBar
        items={[
          { key: 'home', label: 'Home', icon: 'home', active: activeTab === 'home', onPress: () => setActiveTab('home') },
          { key: 'mood', label: 'Stats', icon: 'bar-chart', active: activeTab === 'mood', onPress: () => setActiveTab('mood') },
          { key: 'community', label: 'Community', icon: 'people', active: false, badge: communityBadge, onPress: () => { markCommunitySeen(); router.push('/student/buddy-connect'); } },
          ...(profile?.type === 'PEER' ? [{ key: 'peer', label: 'Peer', icon: 'heart-outline' as const, active: activeTab === 'peer', onPress: () => setActiveTab('peer') }] : []),
          { key: 'setting', label: 'Settings', icon: 'settings-outline', active: false, onPress: () => router.push(settingsRoute as never) },
        ]}
      />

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



const WindIcon: React.FC = () => (
  <Svg width={44} height={34} viewBox="0 0 48 36">
    <Path d="M5 14h21a6 6 0 1 0-6-6" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
    <Path d="M3 22h29a6 6 0 1 1-6 6" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
    <Path d="M7 31h14" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
  </Svg>
);

const JournalIcon: React.FC = () => (
  <Svg width={30} height={34} viewBox="0 0 30 34">
    <Rect x="5" y="3" width="19" height="28" rx="3" fill="none" stroke={C.journalInk} strokeWidth="2" />
    <Path d="M9 3v28M18 3v7l-2.5-2L13 10V3" fill="none" stroke={C.journalInk} strokeWidth="1.8" strokeLinejoin="round" />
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

const HomeButton: React.FC<{ icon: AppIconName; label: string; onPress: () => void; badge?: number }> = ({ icon, label, onPress, badge }) => (
  <TouchableOpacity accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} unread messages` : label}
    style={{ width: '48%', minHeight: 112, paddingVertical: 14, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 14, backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: Colors.accentLight }}
    onPress={onPress}>
    <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: Colors.accentLight, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
      <AppIcon name={icon} size={46} />
      <UnreadBadge count={badge ?? 0} />
    </View>
    <Text style={{ color: C.ink, fontSize: 14, fontWeight: '700', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
  </TouchableOpacity>
);

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, StatusBar } from 'react-native';
import { Colors, Radius, Spacing } from '@/constants/Colors';
import { useProfile } from '@/api/Profile';
import { useAuth } from '@/providers/AuthProvider';
import PeerScreen from './PeerScreen';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { AnimatedBackground } from '@/components/AnimatedBackground';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { MoodCalendar } from '@/components/student/MoodCalendar';
import { ToolkitModal } from '@/components/student/ToolkitModal';
import { AnnouncementsCard } from '@/components/student/AnnouncementsCard';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { profilePics } from '@/constants/ProfilePhotos';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(40, (StatusBar.currentHeight ?? 0) + 20);

// Base tabs for all users
const BASE_TABS = [
  { key: 'home', icon: '🏠' },
  { key: 'mood', icon: '😊' },
  { key: 'sos', icon: '0️⃣' },
  { key: 'setting', icon: '⚙️' },
];

const PEER_TAB = { key: 'peer', icon: '👥' };

function getGreeting(userName?: string) {
  const now = new Date();
  let hour = now.getHours();
  let greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : hour < 21 ? 'Good evening' : 'Good night';
  return userName ? `${greeting}, ${userName}!` : greeting;
}

export default function StudentHome() {
  const params = useLocalSearchParams<{ registration: string }>();
  const [activeTab, setActiveTab] = useState('home');
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [selectedProfilePic, setSelectedProfilePic] = useState(0);
  const [showToolkitPage, setShowToolkitPage] = useState(false);

  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const {
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry
  } = useMoodTracking(session?.user.id, profile?.type);

  const router = useRouter();

  const TABS = React.useMemo(() => {
    const tabs = [...BASE_TABS];
    if (profile?.type === "PEER") tabs.splice(2, 0, PEER_TAB);
    return tabs;
  }, [profile?.type]);

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => {
        router.push({
          pathname: '/student/chat',
          params: { participantId: senderId },
        });
      },
      onMoodTap: () => {
        void (async () => {
          await checkForMoodPrompt();
          setMoodModalVisible(true);
        })();
      },
    });

  useEffect(() => {
    const init = async () => {
      const shouldShow = await checkForMoodPrompt();
      if (shouldShow) setMoodModalVisible(true);
    };
    void init();
  }, [checkForMoodPrompt]);

  useFocusEffect(
    useCallback(() => {
      if (profile?.profile_picture_index !== undefined) {
        setSelectedProfilePic(profile.profile_picture_index);
      }
    }, [profile])
  );

  const handleSelectMood = async (mood: string, note?: string) => saveMood(mood, note ?? '');

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {activeTab === 'home' && <AnimatedBackground />}

      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10 }}>
        {activeTab === 'home' && (
          <>
            <View style={{ position: 'absolute', top: HEADER_TOP_PADDING, left: 16, maxWidth: '92%', zIndex: 10, backgroundColor: Colors.backgroundLight, borderRadius: 20, padding: 6, borderWidth: 2, borderColor: Colors.primary }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Image source={profilePics[selectedProfilePic] ?? profilePics[0]} style={{ width: 32, height: 32, borderRadius: 16 }} />
                <Text style={{ color: Colors.text, fontSize: 13, marginLeft: 10, fontWeight: 'bold', flexShrink: 1 }} numberOfLines={1}>{getGreeting(profile?.name)}</Text>
              </View>
            </View>

            <ScrollView style={{ flex: 1, width: '100%' }} contentContainerStyle={{ alignItems: 'center', paddingTop: 110, paddingHorizontal: 8 }} showsVerticalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
                <HomeButton icon={require('@/assets/images/self help tool kit.png')} label="Toolkit" onPress={() => setShowToolkitPage(true)} />
                <HomeButton icon={require('@/assets/images/calmcampanion.png')} label="Calm Space" onPress={() => router.push('/student/student-calm')} />
                <HomeButton icon={require('@/assets/images/community.png')} label="Community" onPress={() => router.push('/student/buddy-connect')} />
                <HomeButton icon={require('@/assets/images/journal.png')} label="Journal" onPress={() => router.push('/student/journal')} />
                <HomeButton icon={require('@/assets/images/supportself.png')} label="Support" onPress={() => router.push('/student/support')} />
                <HomeButton icon={require('@/assets/images/message.png')} label="Messages" onPress={() => router.push(params.registration ? `/student/message?registration=${params.registration}` : '/student/message')} />
              </View>
              <AnnouncementsCard profileType={profile?.type} />
            </ScrollView>
          </>
        )}

        {activeTab === 'mood' && (
          <ScrollView style={{ flex: 1, width: '100%' }}>
            <MoodCalendar moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
          </ScrollView>
        )}
        {activeTab === 'peer' && profile?.type === "PEER" && <PeerScreen />}
      </View>

      <TabBar tabs={TABS} activeTab={activeTab} setActiveTab={setActiveTab} registration={params.registration} />

      <MoodCheckInModal
        visible={moodModalVisible}
        onClose={() => setMoodModalVisible(false)}
        onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Student'}
        currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress}
        missedPromptsQueue={missedPromptsQueue}
        onUndoMood={deleteMoodEntry}
        onOpenToolkit={() => setShowToolkitPage(true)}
        onOpenSupport={() => router.push('/student/support')}
      />

      <ToolkitModal
        visible={showToolkitPage}
        onClose={() => setShowToolkitPage(false)}
        registration={params.registration}
      />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={() => { void confirmRationale(); }}
        onCancel={cancelRationale}
        title="Notifications"
        description="Calm Space sends notifications only for session reminders, new messages and mood check-ins. You can turn them off anytime in your phone settings."
        iconName="notifications"
        buttonText="Enable"
      />
    </View>
  );
}

interface HomeButtonProps {
  icon: any;
  label: string;
  onPress: () => void;
}

const HomeButton: React.FC<HomeButtonProps> = ({ icon, label, onPress }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityLabel={label}
    style={{ width: 140, maxWidth: '42%', minHeight: 120, paddingVertical: 12, borderRadius: Radius.pill, justifyContent: 'center', alignItems: 'center', margin: 10, backgroundColor: Colors.white, borderWidth: 2, borderColor: Colors.primary, elevation: 4 }}
    onPress={onPress}
  >
    <Image source={icon} style={{ width: 60, height: 60, marginBottom: 8 }} />
    <Text style={{ color: Colors.primary, fontSize: 13, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </TouchableOpacity>
);

interface TabBarProps {
  tabs: { key: string; icon: string }[];
  activeTab: string;
  setActiveTab: (key: string) => void;
  registration?: string;
}

const TabBar: React.FC<TabBarProps> = ({ tabs, activeTab, setActiveTab, registration }) => {
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', backgroundColor: Colors.white, paddingVertical: Spacing.md, borderTopLeftRadius: Radius.pill, borderTopRightRadius: Radius.pill, elevation: 6, borderTopWidth: 3, borderTopColor: Colors.primary }}>
      {tabs.map((tab) => (
        <TouchableOpacity
          key={tab.key}
          accessibilityRole="tab"
          accessibilityLabel={tab.key === 'sos' ? 'Emergency' : tab.key === 'setting' ? 'Settings' : tab.key === 'mood' ? 'Mood' : tab.key === 'peer' ? 'Peer dashboard' : 'Home'}
          accessibilityState={{ selected: activeTab === tab.key }}
          style={{ flex: 1, alignItems: 'center', minHeight: 44, justifyContent: 'center' }}
          onPress={() => {
            if (tab.key === 'setting') router.push(registration ? `/student/student-setting?registration=${registration}` : '/student/student-setting');
            else if (tab.key === 'sos') router.push('/student/emergency');
            else setActiveTab(tab.key);
          }}
        >
          <Text style={{ fontSize: 24, color: activeTab === tab.key ? Colors.primary : '#666' }} maxFontSizeMultiplier={1.4}>{tab.icon}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
};

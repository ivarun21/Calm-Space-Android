import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StatusBar, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import Toast from 'react-native-toast-message';
import { useInsertNotification } from '@/api/Notifications';
import { setupNotificationListeners, removeNotificationListeners } from '@/lib/notificationService';
import { usePermissions } from '@/lib/useAppPermissions';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { AnimatedBackground } from '@/components/AnimatedBackground';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { useCommunity } from '@/hooks/useCommunity';
import { ExpertMoodTab } from '@/components/expert/ExpertMoodTab';
import { ExpertCommunityTab } from '@/components/expert/ExpertCommunityTab';
import { NotificationSender } from '@/components/expert/NotificationSender';
import type { AnnouncementForm } from '@/components/expert/NotificationSender';


// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = Math.max(60, (StatusBar.currentHeight ?? 0) + 20);

export default function ExpertHome() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'home' | 'mood' | 'community'>('home');
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [sendingNotification, setSendingNotification] = useState(false);
  const notificationInFlight = useRef(false);

  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const { mutateAsync: insertNotification } = useInsertNotification();

  const { 
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood
  } = useMoodTracking(session?.user.id, 'EXPERT');

  const { posts, loadingPosts, deletePost } = useCommunity(profile?.registration_number?.toString());

  const { isRationaleVisible, setIsRationaleVisible, requestPermission, checkPermissionStatus } = usePermissions();

  useEffect(() => {
    const init = async () => {
      await checkPermissionStatus('notifications');
      if (await checkForMoodPrompt()) setMoodModalVisible(true);
    };
    init();

    const listeners = setupNotificationListeners(
      () => {},
      async (response) => {
        if (response.notification.request.content.data?.type === 'mood_reminder') {
          await checkForMoodPrompt();
          setMoodModalVisible(true);
        }
      }
    );
    return () => removeNotificationListeners(listeners);
  }, [checkForMoodPrompt, checkPermissionStatus]);

  const handleSelectMood = async (mood: string) => {
    const saved = await saveMood(mood);
    if (saved) setMoodModalVisible(false);
  };

  const handleSendNotification = async (formData: AnnouncementForm): Promise<boolean> => {
    if (notificationInFlight.current) return false;
    if (!session?.user.id || profile?.id !== session.user.id || profile.type !== 'EXPERT') {
      Toast.show({ type: 'error', text1: 'Sign in as an expert to save an announcement' });
      return false;
    }

    notificationInFlight.current = true;
    setSendingNotification(true);
    try {
      await insertNotification({
        sender_id: session.user.id,
        sender_name: profile.name,
        sender_type: 'EXPERT',
        receiver_type: formData.receiver_type,
        title: formData.title,
        message: formData.message,
        priority: formData.priority,
        is_read: false,
        created_at: new Date().toISOString(),
      });
      // A saved database row does not imply push delivery to every recipient.
      Toast.show({ type: 'success', text1: 'Announcement saved' });
      return true;
    } catch {
      Toast.show({ type: 'error', text1: 'Could not save announcement', text2: 'Your draft has been kept.' });
      return false;
    } finally {
      notificationInFlight.current = false;
      setSendingNotification(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {activeTab === 'home' && <AnimatedBackground />}

      <View style={{ flex: 1 }}>
        {activeTab === 'home' && (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: HEADER_TOP_PADDING, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            <View style={{ alignItems: 'center', marginBottom: 30 }}>
              <Text style={{ fontSize: 24, fontWeight: 'bold', color: Colors.primary, maxWidth: '100%' }} numberOfLines={1} adjustsFontSizeToFit>Expert Dashboard</Text>
              <Text style={{ fontSize: 16, color: Colors.textSecondary, maxWidth: '100%' }} numberOfLines={1}>Welcome, {profile?.name}</Text>
            </View>

            <NotificationSender onSend={handleSendNotification} isSending={sendingNotification} />

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
              <ActionButton icon="👥" label="My Clients" onPress={() => router.push('./expert-client')} />
              <ActionButton icon="💬" label="Consultations" onPress={() => router.push(`./consultation`)} />
              <ActionButton icon="📅" label="Schedule" onPress={() => router.push("/expert/schedule")} />
              <ActionButton icon="📚" label="Support" onPress={() => router.push(`/expert/support`)} />
            </View>
          </ScrollView>
        )}

        {activeTab === 'mood' && (
          <ExpertMoodTab moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} />
        )}

        {activeTab === 'community' && (
          <ExpertCommunityTab
            posts={posts}
            loadingPosts={loadingPosts}
            onAddPost={() => {}}
            onDeletePost={(p) => deletePost(p.id)}
            onOpenComments={() => {}}
          />
        )}
      </View>

      <TabBar activeTab={activeTab} setActiveTab={setActiveTab} />

      <MoodCheckInModal
        visible={moodModalVisible}
        onClose={() => setMoodModalVisible(false)}
        onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Expert'}
        currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress}
        missedPromptsQueue={missedPromptsQueue}
      />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={async () => { setIsRationaleVisible(false); await requestPermission('notifications'); }}
        onCancel={() => setIsRationaleVisible(false)}
        title="Notifications"
        description="Calm Space sends notifications only for session reminders, new messages and mood check-ins. You can turn them off anytime in your phone settings."
        iconName="notifications"
        buttonText="Enable"
      />
    </View>
  );
}

const ActionButton = ({ icon, label, onPress }: any) => (
  <TouchableOpacity
    style={{ width: '45%', maxWidth: 260, minHeight: 120, backgroundColor: Colors.white, borderRadius: 25, justifyContent: 'center', alignItems: 'center', margin: '2.5%', paddingHorizontal: 8, paddingVertical: 12, borderWidth: 2, borderColor: Colors.primary, elevation: 4 }}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Text style={{ fontSize: 32, marginBottom: 8 }}>{icon}</Text>
    <Text style={{ color: Colors.primary, fontSize: 14, fontWeight: 'bold', textAlign: 'center' }} numberOfLines={2}>{label}</Text>
  </TouchableOpacity>
);

const TabBar = ({ activeTab, setActiveTab }: any) => {
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', backgroundColor: Colors.white, paddingVertical: 15, borderTopLeftRadius: 25, borderTopRightRadius: 25, elevation: 6, borderTopWidth: 3, borderTopColor: Colors.primary }}>
      <TabItem icon="home" label="Home" active={activeTab === 'home'} onPress={() => setActiveTab('home')} />
      <TabItem icon="calendar" label="Mood" active={activeTab === 'mood'} onPress={() => setActiveTab('mood')} />
      <TabItem icon="people" label="Community" active={activeTab === 'community'} onPress={() => setActiveTab('community')} />
      <TabItem icon="settings" label="Settings" active={false} onPress={() => router.push('./expert-setting')} />
    </View>
  );
};

const TabItem = ({ icon, label, active, onPress }: any) => (
  <TouchableOpacity onPress={onPress} style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }}>
    <Ionicons name={icon as any} size={28} color={active ? Colors.primary : '#666'} />
  </TouchableOpacity>
);

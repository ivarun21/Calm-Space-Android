import { topSafePadding } from '@/lib/topSafePadding';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getGreeting, timeOfDayIcon } from '@/lib/greeting';
import { Colors } from '@/constants/Colors';
import React, { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { profilePics } from '@/constants/ProfilePhotos';
import { facultyProfilePictureIndex, isValidProfilePhotoIndex } from '@/lib/profilePhotoStorage';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import Toast from 'react-native-toast-message';
import { useInsertNotification, useNotificationsByExpertId } from '@/api/Notifications';
import { ensureAutoSlots } from '@/lib/autoSchedule';
import { AnnouncementManager } from '@/components/expert/AnnouncementManager';
import { BlurTargetView } from 'expo-blur';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import { useHomeNotifications } from '@/lib/useHomeNotifications';
import { UnreadBadge } from '@/components/chat/UnreadBadge';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { setCommunityOpen, useCommunityBadge } from '@/lib/useCommunityBadge';
import { PermissionRationaleModal } from '@/components/modals/PermissionRationaleModal';
import { MoodCheckInModal } from '@/components/student/MoodCheckInModal';
import { useMoodTracking } from '@/hooks/useMoodTracking';
import { areEntryGatesClear } from '@/lib/entryGates';
import { useEntryGatesClear } from '@/hooks/useEntryGatesClear';
import { useCommunity } from '@/hooks/useCommunity';
import { ExpertMoodTab } from '@/components/expert/ExpertMoodTab';
import { ExpertCommunityTab } from '@/components/expert/ExpertCommunityTab';
import { AuthorProfilePopup } from '@/components/expert/AuthorProfilePopup';
import { fetchAuthorDetails, type AuthorDetails } from '@/lib/expertCommunityAuthor';
import { NotificationSender } from '@/components/expert/NotificationSender';
import type { AnnouncementForm } from '@/components/expert/NotificationSender';
import { PostModal } from '@/components/admin/modals/PostModal';
import { CommentsModal } from '@/components/admin/modals/CommentsModal';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { ToolkitModal } from '@/components/student/ToolkitModal';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import {
  captureCommunityMedia,
  friendlyCommunityMediaError,
  pickCommunityMedia,
  type CommunityCameraKind,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import type { CommunityPost, PostComment } from '@/types/Community';
import { Alert } from '@/lib/appAlert';
import SmoothFadeIn from '@/components/SmoothFadeIn';
import { KeepAliveTab } from '@/components/KeepAliveTab';
import { usePrefetchRoutes } from '@/lib/usePrefetchRoutes';


// Same header offset as the student front page, grown on devices
// with a taller status bar/notch so nothing touches it.

export default function ExpertHome() {
  const insets = useSafeAreaInsets();
  const keyboardInset = useKeyboardComposerInset();
  const blurTargetRef = useRef<React.ElementRef<typeof View>>(null);
  const router = useRouter();
  usePrefetchRoutes(['/expert/expert-setting', '/expert/consultation', '/expert/expert-client', '/expert/schedule', '/expert/support', '/expert/journal']);
  const tabParam = useLocalSearchParams<{ tab?: string }>().tab;
  // SOS/Settings ke tab bar se aane par wahi tab khule.
  const [activeTab, setActiveTab] = useState<'home' | 'mood' | 'community'>(() =>
    tabParam === 'mood' || tabParam === 'community' ? tabParam : 'home');
  const [prevTabParam, setPrevTabParam] = useState(tabParam);
  if (tabParam !== prevTabParam) {
    setPrevTabParam(tabParam);
    if (tabParam === 'home' || tabParam === 'mood' || tabParam === 'community') setActiveTab(tabParam);
  }
  const [moodModalVisible, setMoodModalVisible] = useState(false);
  const [sendingNotification, setSendingNotification] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const [toolkitOpen, setToolkitOpen] = useState(false);
  const notificationInFlight = useRef(false);

  const { session } = useAuth();
  const unreadMessages = useUnreadMessageCount();
  const { communityBadge, markCommunitySeen } = useCommunityBadge(session?.user.id);
  // Community tab khula ho to badge na badhe.
  useEffect(() => {
    if (activeTab !== 'community') return;
    setCommunityOpen(session?.user.id, true);
    markCommunitySeen();
    return () => setCommunityOpen(session?.user.id, false);
  }, [activeTab, session?.user.id, markCommunitySeen]);
  const { data: profile } = useProfile(session?.user.id);
  const entryGatesClear = useEntryGatesClear(session?.user.id);
  const homeReadyForMood = entryGatesClear && !!profile && profile.id === session?.user.id;
  const selectedProfilePic = isValidProfilePhotoIndex(profile?.profile_picture_index, profilePics.length)
    ? profile.profile_picture_index
    : facultyProfilePictureIndex(profile?.course, null, profilePics.length);

  // Expert slots for the next 30 days appear automatically.
  useEffect(() => { void ensureAutoSlots(profile); }, [profile]);
  const { mutateAsync: insertNotification } = useInsertNotification();
  const { data: announcements = [] } = useNotificationsByExpertId(session?.user.id);

  const { 
    moodHistory, dailyMoodEntries, todayMoodProgress, currentPromptInfo,
    missedPromptsQueue, checkForMoodPrompt, saveMood, deleteMoodEntry, updateMoodEntry, dismissMoodPrompt
  } = useMoodTracking(session?.user.id, 'EXPERT');

  const {
    posts, loadingPosts, postsError, refetchPosts, fetchNextPage, hasNextPage, deletePost, createPost,
    fetchComments, addComment, deleteOwnComment,
  } = useCommunity(profile?.registration_number?.toString(), activeTab === 'community');
  const { block } = useBlockedUsers(session?.user.id ?? null);

  // Community add-post / comments (existing modals reused).
  const [postModalVisible, setPostModalVisible] = useState(false);
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<CommunityMediaSelection | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const commentsRequest = useRef(0);
  const [authorPost, setAuthorPost] = useState<CommunityPost | null>(null);
  const [authorDetails, setAuthorDetails] = useState<AuthorDetails | null>(null);

  // Never keep another account's drafts/comments on screen.
  const [prevSessionId, setPrevSessionId] = useState<string | undefined>(undefined);
  if (session?.user.id !== prevSessionId) {
    setPrevSessionId(session?.user.id);
    setPostModalVisible(false);
    setCommentsModalVisible(false);
    setSelectedPost(null);
    setComments([]);
    setNewComment('');
    setAuthorPost(null);
    setAuthorDetails(null);
    setPostText('');
    setSelectedMedia(null);
  }
  useEffect(() => {
    commentsRequest.current++;
  }, [session?.user.id]);

  const handlePickMedia = async () => {
    try {
      const media = await pickCommunityMedia();
      if (media) setSelectedMedia(media);
    } catch (error) {
      Alert.alert('Media not added', friendlyCommunityMediaError(error));
    }
  };

  const handleCaptureMedia = async (kind: CommunityCameraKind) => {
    try {
      const media = await captureCommunityMedia(kind);
      if (media) setSelectedMedia(media);
    } catch (error) {
      Alert.alert('Media not added', friendlyCommunityMediaError(error));
    }
  };

  const handleCreatePost = async () => {
    if (isPosting) return;
    // Close the composer at once: the post already shows in the feed
    // (optimistic) and no waiting box shakes on screen while it saves.
    const draftText = postText;
    const draftMedia = selectedMedia;
    setPostModalVisible(false);
    Keyboard.dismiss();
    setIsPosting(true);
    setPostText('');
    setSelectedMedia(null);
    try {
      const ok = await createPost(draftText, draftMedia, {
        name: profile?.name || undefined,
        username: profile?.username || undefined,
        profilePic: profile?.profile_picture_index ?? 0,
        type: profile?.type || 'EXPERT',
      });
      if (!ok) {
        setPostText(draftText);
        setSelectedMedia(draftMedia);
        setPostModalVisible(true);
      }
    } catch {
      // Draft wapas composer mein: post khoya nahi, dobara try ho sakta hai.
      setPostText(draftText);
      setSelectedMedia(draftMedia);
      setPostModalVisible(true);
      Alert.alert('Post not saved', 'Please check your connection and try again.');
    } finally {
      setIsPosting(false);
    }
  };

  const loadComments = async (postId: string) => {
    const request = ++commentsRequest.current;
    let next: PostComment[] | null = null;
    try {
      next = await fetchComments(postId);
    } catch {
      next = null;
    }
    if (commentsRequest.current !== request) return;
    if (next === null) {
      Alert.alert('Comments unavailable', 'Please try again.');
      return;
    }
    setComments(next);
  };

  const handleOpenComments = (post: CommunityPost) => {
    setSelectedPost(post);
    setComments([]);
    setNewComment('');
    setCommentsModalVisible(true);
    void loadComments(post.id);
  };

  const handleAddComment = async () => {
    if (!selectedPost) return;
    const draft = newComment;
    if (await addComment(selectedPost.id, draft)) {
      setNewComment(current => current === draft ? '' : current);
      void loadComments(selectedPost.id);
    }
  };

  const handleDeleteComment = (commentId: string) => {
    if (!selectedPost) return;
    Alert.alert('Delete Comment', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: async () => {
          if (await deleteOwnComment(commentId) && selectedPost) {
            void loadComments(selectedPost.id);
          }
        },
      },
    ]);
  };

  const [menuPost, setMenuPost] = useState<CommunityPost | null>(null);
  const handleOpenPostMenu = (post: CommunityPost) => {
    if (!session?.user.id) return;
    setMenuPost(post);
  };

  // Expert community author popup + direct message (expert panel only).
  const [authorLoading, setAuthorLoading] = useState(false);
  const authorRequest = useRef(0);
  const handleOpenAuthor = (post: CommunityPost) => {
    if (!session?.user.id || !post.author_id) return;
    const request = ++authorRequest.current;
    setAuthorPost(post);
    setAuthorDetails(null);
    setAuthorLoading(true);
    void fetchAuthorDetails(post.author_id).then(details => {
      if (authorRequest.current !== request) return;
      setAuthorDetails(details);
    }).catch(() => {
      if (authorRequest.current !== request) return;
      setAuthorDetails(null);
    }).finally(() => {
      if (authorRequest.current === request) setAuthorLoading(false);
    });
  };
  const closeAuthor = () => {
    authorRequest.current++;
    setAuthorPost(null);
    setAuthorDetails(null);
    setAuthorLoading(false);
  };
  const messageAuthor = (authorId: string) => {
    if (!authorId || authorId === session?.user.id) return;
    closeAuthor();
    router.push({ pathname: '/expert/expert-chat', params: { studentId: authorId } });
  };

  const { isRationaleVisible, confirmRationale, cancelRationale } =
    useHomeNotifications({
      userId: session?.user.id,
      onMessageTap: (senderId) => {
        router.push({
          pathname: '/expert/expert-chat',
          params: { studentId: senderId },
        });
      },
      onMoodTap: () => {
        if (!areEntryGatesClear(session?.user.id)) return;
        void (async () => {
          if (await checkForMoodPrompt()) setMoodModalVisible(true);
        })();
      },
      onEventTap: (type) => {
        if (type === 'booking') {
          router.push('/expert/expert-client');
        } else if (type === 'community_post') {
          markCommunitySeen();
          setActiveTab('community');
        } else {
          setActiveTab('home');
          setAnnouncementsOpen(true);
        }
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

  const handleSelectMood = async (mood: string, note?: string) => saveMood(mood, note ?? '');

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
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />

      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
        <SmoothFadeIn style={{ width: '100%' }}>
        <KeepAliveTab active={activeTab === 'home'}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 0, paddingBottom: GLASS_TAB_BAR_SPACE }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <ScreenHeader style={{ marginHorizontal: -22, marginBottom: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                <MaterialCommunityIcons name={timeOfDayIcon().name} size={19} color={timeOfDayIcon().color} />
                <Text style={{ color: '#4B4560', fontSize: 14, fontWeight: '600', flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55}>{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setAnnouncementsOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={announcements.length ? `Announcements, ${announcements.length}` : 'Announcements'}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: '#EFE9FB' }}
              >
                <Ionicons name="notifications-outline" size={22} color={'#5B4BC4'} />
                {announcements.length > 0 && (
                  <View style={{ position: 'absolute', top: 2, right: 2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D64545' }}>
                    <Text style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>{announcements.length > 99 ? '99+' : announcements.length}</Text>
                  </View>
                )}
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Profile and settings" onPress={() => router.push('/expert/expert-setting')}>
                <Image source={profilePics[selectedProfilePic] ?? profilePics[0]} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#FEFCFF' }} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: '#171233', fontSize: 32, fontWeight: '800', marginTop: 12 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{getGreeting()}</Text>
            <Text style={{ color: '#4B4560', fontSize: 15, marginTop: 6 }}>Welcome{profile?.name ? `, ${profile.name}` : ''}. Take a gentle breath and check in with yourself.</Text>
            </ScreenHeader>

            <NotificationSender onSend={handleSendNotification} isSending={sendingNotification} />

            {/* Student Home jaisa hi design, colour aur naam same to same. */}
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Breathe, 4-7-8 technique, 5 minutes, start session"
              activeOpacity={0.85} onPress={() => router.push('/expert/toolkit/toolkit-breathing' as never)}
              style={{ backgroundColor: '#EFE9FB', borderWidth: 1, borderColor: '#D9CFF5', borderRadius: 28, padding: 22, minHeight: 168, overflow: 'hidden', marginTop: 16 }}>
              <View style={{ position: 'absolute', right: 18, top: 24, width: 118, height: 118, borderRadius: 59, backgroundColor: '#E4D8FA', alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: '#D3BDF6', alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#B388F0' }} />
                </View>
              </View>
              <WindIcon />
              <Text style={{ color: '#171233', fontSize: 23, fontWeight: '800', marginTop: 14, paddingRight: 112 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Breathe</Text>
              <Text style={{ color: '#5B4BC4', fontSize: 14, fontWeight: '600', marginTop: 4, paddingRight: 112 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>4-7-8 Technique • 5 min</Text>
              <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginTop: 16 }}>
                <Text style={{ color: '#5B4BC4', fontSize: 13, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Start Session</Text>
                <Ionicons name="arrow-forward" size={14} color="#5B4BC4" />
              </View>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', gap: 14, marginTop: 16 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Journal, write your thoughts"
                onPress={() => router.push('/expert/journal' as never)}
                style={{ flex: 1, backgroundColor: '#FBDCE6', borderRadius: 26, padding: 18, minHeight: 168 }}>
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center' }}>
                  <JournalIcon />
                </View>
                <Text style={{ color: '#9D174D', fontSize: 21, fontWeight: '800', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Journal</Text>
                <Text style={{ color: '#9D174D', fontSize: 13, fontWeight: '600', marginTop: 3 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Write your thoughts</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: '#F6C3D4', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 }}>
                  <Text style={{ color: '#9D174D', fontSize: 11, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Write today</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Create, free canvas, doodle and unwind"
                onPress={() => router.push('/expert/doodle' as never)}
                style={{ flex: 1, backgroundColor: '#E3EAFB', borderRadius: 26, padding: 18, minHeight: 168 }}>
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center' }}>
                  <CreateIcon />
                </View>
                <Text style={{ color: '#171233', fontSize: 21, fontWeight: '800', marginTop: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Create</Text>
                <Text style={{ color: '#4B4560', fontSize: 13, fontWeight: '600', marginTop: 3 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Free Canvas</Text>
                <View style={{ alignSelf: 'flex-start', backgroundColor: '#C9D6F6', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 12 }}>
                  <Text style={{ color: '#35509E', fontSize: 11, fontWeight: '700' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Doodle & unwind</Text>
                </View>
              </TouchableOpacity>
            </View>

            <Text style={{ color: '#171233', fontSize: 24, fontWeight: '800', marginTop: 8, marginBottom: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Your Space</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
              <ActionButton icon="people" label="My Clients" tint="#EFE9FB" ink="#5B4BC4" onPress={() => router.push('/expert/expert-client')} />
              <ActionButton icon="chatbubbles" label="Consultations" tint="#FBDCE6" ink="#9D174D" badge={unreadMessages} onPress={() => router.push(`/expert/consultation`)} />
              <ActionButton icon="calendar" label="Schedule" tint="#E3EAFB" ink="#2E6BD8" onPress={() => router.push("/expert/schedule")} />
              <ActionButton icon="book" label="Support" tint="#FFFFFF" ink="#5B4BC4" onPress={() => router.push(`/expert/support`)} />
              <ActionButton icon="sparkles" label="Toolkit" tint="#E4F3E8" ink="#2F6B45" wide onPress={() => setToolkitOpen(true)} />
            </View>
          </ScrollView>
        </KeepAliveTab>

        <KeepAliveTab active={activeTab === 'mood'}>
          <ExpertMoodTab moodHistory={moodHistory} dailyMoodEntries={dailyMoodEntries} todayMoodProgress={todayMoodProgress} onUpdateEntry={updateMoodEntry} onDeleteEntry={deleteMoodEntry} />
        </KeepAliveTab>

        <KeepAliveTab active={activeTab === 'community'}>
          <ExpertCommunityTab
            active={activeTab === 'community'}
            posts={posts}
            loadingPosts={loadingPosts}
            postsError={postsError}
            onRetryPosts={() => { void refetchPosts(); }}
            currentUserId={session?.user.id ?? null}
            onAddPost={() => setPostModalVisible(true)}
            onDeletePost={(post) => {
              Alert.alert('Delete Post', 'Are you sure you want to delete this post?', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => { void deletePost(post.id); } },
              ]);
            }}
            onOpenComments={handleOpenComments}
            onOpenPostMenu={handleOpenPostMenu}
            onOpenAuthor={handleOpenAuthor}
            onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
          />
        </KeepAliveTab>
        </SmoothFadeIn>
      </BlurTargetView>

      <TabBar activeTab={activeTab} setActiveTab={setActiveTab} blurTarget={blurTargetRef} communityBadge={communityBadge} markCommunitySeen={markCommunitySeen} />

      <MoodCheckInModal
        visible={moodModalVisible}
        onClose={() => setMoodModalVisible(false)}
        onSkip={() => { void dismissMoodPrompt(); }}
        onSelectMood={handleSelectMood}
        studentName={profile?.name || 'Expert'}
        currentPromptInfo={currentPromptInfo}
        todayMoodProgress={todayMoodProgress}
        missedPromptsQueue={missedPromptsQueue}
        onUndoMood={deleteMoodEntry}
        onUpdateMoodNote={updateMoodEntry}
      />

      <PostModal
        visible={postModalVisible}
        postText={postText}
        selectedMedia={selectedMedia}
        isPosting={isPosting}
        onClose={() => setPostModalVisible(false)}
        onPostTextChange={setPostText}
        onPickMedia={() => { void handlePickMedia(); }}
        onCaptureMedia={(kind) => { void handleCaptureMedia(kind); }}
        onRemoveMedia={() => setSelectedMedia(null)}
        onSubmit={() => { void handleCreatePost(); }}
      />

      <CommentsModal
        visible={commentsModalVisible}
        post={selectedPost}
        comments={comments}
        newComment={newComment}
        currentUserId={session?.user.id ?? null}
        onClose={() => {
          commentsRequest.current++;
          setCommentsModalVisible(false);
          setSelectedPost(null);
          setComments([]);
          setNewComment('');
        }}
        onNewCommentChange={setNewComment}
        onAddComment={() => { void handleAddComment(); }}
        onDeleteComment={handleDeleteComment}
      />

      <PostMenuSheet
        visible={menuPost !== null}
        onClose={() => setMenuPost(null)}
        actions={menuPost && session?.user.id ? [
          ...(menuPost.author_id !== session.user.id ? [{
            key: 'message', label: 'Message', icon: 'chatbubble-outline' as const,
            onPress: () => messageAuthor(menuPost.author_id),
          }] : []),
          {
            key: 'report', label: 'Report post', icon: 'flag-outline',
            onPress: () => promptReport({
              reporterId: session.user.id, targetType: 'post', targetId: menuPost.id,
              reportedUserId: menuPost.author_id,
            }),
          },
          {
            key: 'block', label: 'Block author', icon: 'ban-outline', destructive: true,
            onPress: () => {
              // Expert Student/Peer ko block kare to account block:
              // user auto logout, unblock tak login band.
              const accountBlock = ['STUDENT', 'PEER'].includes(
                (menuPost.author_type ?? '').toUpperCase());
              promptBlock('this user', () => {
                void block(menuPost.author_id).then((ok) => Toast.show({
                  type: ok ? 'success' : 'error',
                  text1: ok ? 'User blocked' : 'Block not fully saved',
                  text2: ok
                    ? accountBlock
                      ? 'They have been signed out and cannot sign in until you unblock them.'
                      : 'You will not be able to send them new messages until you unblock them.'
                    : 'It may only apply on this device; please try again later.',
                }));
              }, accountBlock);
            },
          },
        ] : []}
      />
      <Modal statusBarTranslucent navigationBarTranslucent visible={announcementsOpen} animationType="slide" transparent onRequestClose={() => setAnnouncementsOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: 'rgba(23,18,51,0.35)', justifyContent: 'flex-end', paddingBottom: keyboardInset }}
          onPress={() => setAnnouncementsOpen(false)}
          accessibilityLabel="Close announcements"
        >
          <Pressable
            onPress={() => {}}
            style={{ backgroundColor: '#F7F0FE', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, maxHeight: '85%', width: '100%', maxWidth: 640, alignSelf: 'center' }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: '#171233' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Announcements</Text>
              <TouchableOpacity
                onPress={() => setAnnouncementsOpen(false)}
                accessibilityRole="button"
                accessibilityLabel="Close announcements"
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Ionicons name="close" size={26} color={'#5B4BC4'} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <AnnouncementManager expertId={session?.user.id} inSheet />
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <AuthorProfilePopup
        visible={authorPost !== null}
        fallbackName={authorPost?.author_name ?? ''}
        fallbackType={authorPost?.author_type ?? ''}
        fallbackPic={authorPost?.author_profile_pic ?? 0}
        details={authorDetails}
        loading={authorLoading}
        onClose={closeAuthor}
        onMessage={() => { if (authorPost) messageAuthor(authorPost.author_id); }}
      />

      <ToolkitModal visible={toolkitOpen} onClose={() => setToolkitOpen(false)} registration={profile?.registration_number?.toString()} area="expert" />

      <ReportReasonHost />

      <PermissionRationaleModal
        isVisible={isRationaleVisible}
        onConfirm={() => { void confirmRationale(); }}
        onCancel={cancelRationale}
        title="Notifications"
        description="Calm Space sends notifications only for session reminders, new messages, mood check-ins and motivational quotes. You can turn them off anytime in your phone settings."
        iconName="notifications"
        buttonText="Enable"
      />
    </View>
  );
}

const ActionButton = ({ icon, label, onPress, badge, tint = '#FFFFFF', ink = '#5B4BC4', wide = false }: any) => (
  <TouchableOpacity
    style={{ width: wide ? '100%' : '48%', minHeight: 112, backgroundColor: tint, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 14, paddingHorizontal: 8, paddingVertical: 14, borderWidth: 1, borderColor: '#E7E4FB' }}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={badge ? `${label}, ${badge} unread messages` : label}
  >
    <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#FEFCFF', alignItems: 'center', justifyContent: 'center', marginBottom: 8, position: 'relative' }}>
      <Ionicons name={icon} size={30} color={ink} />
      <UnreadBadge count={badge ?? 0} />
    </View>
    <Text style={{ color: '#171233', fontSize: 14, fontWeight: '700', textAlign: 'center' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>{label}</Text>
  </TouchableOpacity>
);

const TabBar = ({ activeTab, setActiveTab, blurTarget, communityBadge, markCommunitySeen }: any) => {
  const router = useRouter();
  return (
    <GlassTabBar
      blurTarget={blurTarget}
      items={[
        { key: 'home', label: 'Home', icon: 'home', active: activeTab === 'home', onPress: () => setActiveTab('home') },
        { key: 'mood', label: 'Stats', icon: 'bar-chart', active: activeTab === 'mood', onPress: () => setActiveTab('mood') },
        { key: 'community', label: 'Community', icon: 'people', active: activeTab === 'community', badge: communityBadge, onPress: () => { markCommunitySeen?.(); setActiveTab('community'); } },
        { key: 'settings', label: 'Settings', icon: 'settings', active: false, onPress: () => router.push('/expert/expert-setting') },
      ]}
    />
  );
};

// Student Home wale hi icon, design same to same rahe.
const WindIcon: React.FC = () => (
  <Svg width={44} height={34} viewBox="0 0 48 36">
    <Path d="M5 14h21a6 6 0 1 0-6-6" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
    <Path d="M3 22h29a6 6 0 1 1-6 6" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
    <Path d="M7 31h14" fill="none" stroke="#7A5FD0" strokeWidth="2.6" strokeLinecap="round" />
  </Svg>
);

const JournalIcon: React.FC = () => (
  <Svg width={30} height={34} viewBox="0 0 30 34">
    <Rect x="5" y="3" width="19" height="28" rx="3" fill="none" stroke="#9D174D" strokeWidth="2" />
    <Path d="M9 3v28M18 3v7l-2.5-2L13 10V3" fill="none" stroke="#9D174D" strokeWidth="1.8" strokeLinejoin="round" />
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

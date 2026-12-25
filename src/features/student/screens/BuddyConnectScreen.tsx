import { topSafePadding } from '@/lib/topSafePadding';
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { Colors } from '@/constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import { Image as ExpoImage } from 'expo-image';
import { ActivityIndicator, View, TouchableOpacity, Text, Modal, TextInput, FlatList, Image, Keyboard, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { profilePics } from '@/constants/ProfilePhotos';
import { supabase, SUPABASE_URL } from '@/lib/supabase';
import { requestEventPush } from '@/lib/notificationService';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { FEED_MAX_PAGES, mergePages, nextPageParam, pageRange } from '@/lib/pagination';
import { CommunityPost, PostComment } from '@/types/Community';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { filterBlockedContent } from '@/lib/userSafety';
import { promptBlock, promptReport } from '@/lib/reportPrompt';
import { ReportReasonHost } from '@/components/modals/ReportReasonHost';
import { PostMenuSheet } from '@/components/PostMenuSheet';
import {
  COMMUNITY_IMAGE_WIDTH, SignedCommunityImage, SignedCommunityVideo,
} from '@/components/community/SignedCommunityMedia';
import { resolveSignedStorageUrl } from '@/lib/signedStorageUrl';
import {
  captureCommunityMedia,
  friendlyCommunityMediaError,
  pickCommunityMedia,
  uploadCommunityMedia,
  type CommunityCameraKind,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import {
  confirmOptimisticPost,
  makeOptimisticPost,
  makeOptimisticPostId,
  prependOptimisticPost,
  removeOptimisticPost,
  type CommunityPages,
} from '@/lib/communityOptimistic';
import { CommunityMediaPreview } from '@/components/community/CommunityMediaPreview';
import { CommunityMediaSourceButtons } from '@/components/community/CommunityMediaSourceButtons';
import { isOwnedCommunityPost, isConfirmedCommunityPostInsert, isConfirmedCommunityCommentInsert, isConfirmedCommunityPostDelete, getOwnedCommunityMediaPath, normalizeJoinedProfile } from '@/lib/communitySafety';
import { FIELD_LIMITS, validateCommunityComment, validateCommunityPost } from '@/lib/validation';
import { Alert } from '@/lib/appAlert';
import { uniqueChannelName } from '@/lib/realtimeChannel';
import { GLASS_TAB_BAR_SPACE, GlassTabBar } from '@/components/GlassTabBar';
import { useKeyboardComposerInset } from '@/lib/useComposerPadding';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AutoRetry } from '@/components/AutoRetry';
import { markCommunitySeen, setCommunityOpen } from '@/lib/useCommunityBadge';

// Keep the existing header offset, but grow it on devices with a taller status bar/notch.
const HEADER_TOP_PADDING = topSafePadding(50, 20);

// Expert ke post par photo ke aage chhota sa badge, taaki student
// ko pata chale ye expert ki post hai. Student/peer ke liye kuch
// nahi, community anonymous hi rehti hai.
function ExpertBadge({ authorType }: { authorType?: string | null }) {
  if ((authorType ?? '').toUpperCase() !== 'EXPERT') return null;
  return (
    <View style={{
      alignSelf: 'flex-start',
      backgroundColor: '#E7E4FB',
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      marginBottom: 3,
    }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: '#5B4BC4' , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>Expert</Text>
    </View>
  );
}


export default function BuddyConnect() {
  // Comments sheet keyboard inset: edge-to-edge Android par window
  // resize nahi hoti aur KAV behavior="height" sheet ko double-shrink
  // karke neeche gap/flicker deta tha (dusre phone par video). Manual
  // inset = keyboard height minus window jitni pehle hi chhoti hui.
  const commentsKeyboardInset = useKeyboardComposerInset();
  // Modal ab poori screen cover karta hai (statusBarTranslucent +
  // navigationBarTranslucent): sheet ke neeche feed nahi dikhegi,
  // aur comments input navigation/gesture bar ke upar rahega.
  const safeInsets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const viewerId = session?.user?.id ?? null;
  const accountRef = useRef(viewerId);
  useLayoutEffect(() => {
    accountRef.current = viewerId;
  }, [viewerId]);
  const selectedPostRef = useRef<string | null>(null);
  const commentsRequest = useRef(0);
  const postingLock = useRef(false);
  const commentingLock = useRef(false);
  const deletingPosts = useRef(new Set<string>());
  const studentRegNo = profile?.id === viewerId && Number.isSafeInteger(profile.registration_number) &&
    profile.registration_number > 0 ? String(profile.registration_number) : '';

  // Har query/post par server getUser() slow tha; asal jaanch
  // session + RLS se hoti hai. Yahan sirf account badla to nahi,
  // ye pakka karo.
  const verifiedViewer = async (id: string): Promise<boolean> =>
    accountRef.current === id;
  const [modalVisible, setModalVisible] = useState(false);
  const [draftOwnerId, setDraftOwnerId] = useState<string | null>(null);
  const [postText, setPostText] = useState('');
  const [selectedMedia, setSelectedMedia] = useState<CommunityMediaSelection | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [commentsModalVisible, setCommentsModalVisible] = useState(false);
  const [commentsOwnerId, setCommentsOwnerId] = useState<string | null>(null);

// ... inside BuddyConnect component
  const [selectedPostForComments, setSelectedPostForComments] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsLoadError, setCommentsLoadError] = useState(false);
  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [isCommenting, setIsCommenting] = useState(false);
  const deletingComments = useRef(new Set<string>());

  const { blockedIds, block } = useBlockedUsers(viewerId);
  const { data: postPages, isLoading: loadingPosts, isError: postsError, refetch: refetchPosts, fetchNextPage, hasNextPage } = useInfiniteQuery({
    queryKey: ['community_posts', viewerId],
    enabled: Boolean(viewerId),
    initialPageParam: 0,
    // Memory limit expert feed jaisa hi: sabse taaza 200 posts
    // (10 pages) se zyada phone par nahi rehte.
    maxPages: FEED_MAX_PAGES,
    getNextPageParam: (lastPage: CommunityPost[], allPages: CommunityPost[][]) => nextPageParam(lastPage.length, allPages.length),
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const id = viewerId;
      if (!id || !await verifiedViewer(id)) throw new Error('Community login required');
      const [from, to] = pageRange(pageParam);
      const { data, error } = await supabase.from('community_feed')
        .select('id, author_id, author_profile_pic, author_type, content, media_url, media_type, created_at')
        .order('created_at', { ascending: false }).range(from, to);
      let rows: CommunityPost[];
      if (error) {
        const { data: legacy, error: fallbackError } = await supabase.from('community_post')
          .select('id, profile_id, user_id, content, media_url, media_type, created_at, profiles(profile_picture_index, type)')
          .order('created_at', { ascending: false }).range(from, to);
        if (fallbackError) throw new Error('Feed unavailable');
        rows = (legacy ?? []).map(p => {
          const author = normalizeJoinedProfile(p.profiles);
          return {
          id: p.id, author_id: p.profile_id || p.user_id,
          author_name: '',
          author_username: '',
          author_profile_pic: author?.profile_picture_index || 0,
          author_type: author?.type || 'STUDENT',
          content: p.content, media_url: p.media_url, media_type: p.media_type, created_at: p.created_at,
          };
        });
      } else {
        // Anonymous for students/peers: author name/username never
        // enter state here, even if the feed view returns them.
        rows = ((data ?? []) as CommunityPost[]).map(row => ({
          ...row, author_name: '', author_username: '',
        }));
      }
      if (!await verifiedViewer(id)) throw new Error('Community account changed');
      return rows;
    },
    staleTime: 1000 * 60 * 5,
  });

  const posts = mergePages(postPages?.pages ?? []);

  // Avoid keeping another signed-in user's drafts and comments:
  // account badalte hi render me hi saaf, purana draft ek frame bhi nahi.
  const [prevViewerId, setPrevViewerId] = useState(viewerId);
  if (prevViewerId !== viewerId) {
    setPrevViewerId(viewerId);
    setModalVisible(false);
    setDraftOwnerId(null);
    setCommentsModalVisible(false);
    setCommentsOwnerId(null);
    setSelectedPostForComments(null);
    setComments([]);
    setCommentsLoading(false);
    setCommentsLoadError(false);
    setNewComment('');
    setPostText('');
    setSelectedMedia(null);
  }
  useEffect(() => {
    // In-flight comment loads for the old account must not publish.
    commentsRequest.current++;
    selectedPostRef.current = null;
  }, [viewerId]);

  // Realtime + poll sirf screen dikh rahi ho tab: peeche padi
  // screen har 45 second me feed refresh karke network/battery
  // khaati thi. Community khula hai ye badge ko bhi batao taaki
  // dekhte hue nayi post par badge na badhe.
  useFocusEffect(useCallback(() => {
    if (!viewerId) return;
    const id = viewerId;
    setCommunityOpen(id, true);
    void markCommunitySeen(id);
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase.channel(uniqueChannelName('community_posts_' + id))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_post' },
        () => {
          if (accountRef.current !== id) return;
          if (refreshTimer) clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => {
            if (accountRef.current === id) {
              void queryClient.invalidateQueries({ queryKey: ['community_posts', id] });
            }
          }, 800);
        }).subscribe((status) => {
          // Reconnect par beech ke post changes ke liye ek baar refresh.
          if (status === 'SUBSCRIBED' && accountRef.current === id) {
            void queryClient.invalidateQueries({ queryKey: ['community_posts', id] });
          }
        });
    // Realtime kabhi band/miss ho jaye to bhi nayi post apne aap
    // aa jaye: screen khuli ho tab har 45 second me ek baar
    // peeche se refresh, user ko kuch dabana nahi padta.
    const pollTimer = setInterval(() => {
      if (accountRef.current === id) {
        void queryClient.invalidateQueries({ queryKey: ['community_posts', id] });
      }
    }, 45_000);
    return () => {
      setCommunityOpen(id, false);
      void markCommunitySeen(id);
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(pollTimer);
      void supabase.removeChannel(channel);
    };
  }, [viewerId, queryClient]));

  const pickMedia = async () => {
    const id = viewerId;
    if (!id) return;
    try {
      const media = await pickCommunityMedia();
      if (media && await verifiedViewer(id)) setSelectedMedia(media);
    } catch (error) {
      if (accountRef.current === id) {
        Alert.alert('Media not added', friendlyCommunityMediaError(error));
      }
    }
  };

  const captureMedia = async (kind: CommunityCameraKind) => {
    const id = viewerId;
    if (!id) return;
    try {
      const media = await captureCommunityMedia(kind);
      if (media && await verifiedViewer(id)) setSelectedMedia(media);
    } catch (error) {
      if (accountRef.current === id) {
        Alert.alert('Media not added', friendlyCommunityMediaError(error));
      }
    }
  };

  const createPost = async () => {
    if (postingLock.current) return;
    const owner = viewerId;
    const media = selectedMedia;
    if (!owner || profile?.id !== owner || !studentRegNo) {
      Alert.alert('Account required', 'Please sign in again before creating a post.');
      return;
    }
    const checked = validateCommunityPost(postText);
    if (!checked.ok) {
      Alert.alert('Invalid post', checked.error);
      return;
    }
    const draft = checked.value;
    if (!draft && !media) {
      Alert.alert('Invalid post', 'Add text or media to your post.');
      return;
    }
    postingLock.current = true;
    // Close the composer immediately and show the post at the top of
    // the feed. The old flow kept the centred box on screen during
    // the 2-3s upload while the keyboard/layout resized around it,
    // which is what made it shake up and down.
    const tempId = makeOptimisticPostId();
    const optimistic = makeOptimisticPost({
      id: tempId,
      authorId: owner,
      // Anonymous for student/peer: no name ever enters the row.
      authorName: '',
      authorUsername: '',
      authorProfilePic: profile?.profile_picture_index ?? 0,
      authorType: profile?.type || 'STUDENT',
      content: draft,
      media,
    });
    queryClient.setQueryData<CommunityPages>(
      ['community_posts', owner],
      (data) => prependOptimisticPost(data, optimistic),
    );
    let uploadedMediaUrl: string | null = null;
    // Pehle box band (bina animation), phir keyboard aur draft saaf:
    // band hote box ka content badle to wo hilta dikhta hai.
    setModalVisible(false);
    Keyboard.dismiss();
    setIsPosting(true);
    setDraftOwnerId(null);
    setPostText('');
    setSelectedMedia(null);
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const mediaUrl = media
        ? await uploadCommunityMedia(media.uri, media.type, owner, verifiedViewer, media)
        : null;
      uploadedMediaUrl = mediaUrl;
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      // created_at server ka default: phone ki ghadi galat ho to
      // post galat time/jagah par dikhti thi.
      const { data, error } = await supabase.from('community_post').insert([{
        profile_id: owner, user_id: studentRegNo,
        content: draft, media_url: mediaUrl, media_type: media?.type || null,
      }]).select('id, profile_id, created_at').maybeSingle();
      if (error || !data || !isConfirmedCommunityPostInsert(data, owner)) {
        throw new Error('Post save not confirmed');
      }
      queryClient.setQueryData<CommunityPages>(
        ['community_posts', owner],
        (pages) => confirmOptimisticPost(pages, tempId, {
          ...optimistic, id: data.id, media_url: mediaUrl,
          created_at: typeof data.created_at === 'string' && data.created_at
            ? data.created_at : optimistic.created_at,
        }),
      );
      // Nayi post ka notification sabko, app band ho tab bhi.
      void requestEventPush('community_post', String(data.id));
    } catch (error) {
      // The post did not save: remove the uploaded file so it does
      // not stay behind as an orphan in storage.
      if (uploadedMediaUrl) {
        const mediaPath = getOwnedCommunityMediaPath(uploadedMediaUrl, owner, SUPABASE_URL);
        if (mediaPath) {
          await supabase.storage.from('media').remove([mediaPath]).catch(() => undefined);
        }
      }
      queryClient.setQueryData<CommunityPages>(
        ['community_posts', owner],
        (pages) => removeOptimisticPost(pages, tempId),
      );
      if (accountRef.current === owner) {
        // Draft restored in the composer, with the clear reason.
        setPostText(draft);
        setSelectedMedia(media);
        setDraftOwnerId(owner);
        setModalVisible(true);
        Alert.alert(
          'Post not saved',
          media
            ? `${friendlyCommunityMediaError(error)} Your draft is still available.`
            : 'Could not confirm the post was saved. Your draft is still available.',
        );
      }
    } finally {
      postingLock.current = false;
      if (accountRef.current === owner) setIsPosting(false);
    }
  };



  const fetchComments = async (postId: string, before?: string) => {
    const owner = viewerId;
    const request = ++commentsRequest.current;
    if (!before) { setComments([]); setHasMoreComments(false); }
    if (!owner || selectedPostRef.current !== postId) return;
    setCommentsLoading(true);
    setCommentsLoadError(false);
    try {
      if (!await verifiedViewer(owner)) return;
      // Page-page karke comments: pehle latest 200, phir button se
      // purane aur. Hard limit nahi, poori history khulti hai.
      let commentsQuery = supabase.from('community_comments')
        .select('id, post_id, author_id, author_profile_pic, author_type, content, created_at').eq('post_id', postId);
      if (before) commentsQuery = commentsQuery.lt('created_at', before);
      const { data, error } = await commentsQuery
        .order('created_at', { ascending: false }).limit(200);
      let next: PostComment[];
      let rawCount = data?.length ?? 0;
      if (error) {
        let fallbackQuery = supabase.from('post_comment')
          .select('id, post_id, profile_id, content, created_at, profiles(profile_picture_index, type)')
          .eq('post_id', postId);
        if (before) fallbackQuery = fallbackQuery.lt('created_at', before);
        const { data: fallback, error: fbError } = await fallbackQuery
          .order('created_at', { ascending: false }).limit(200);
        rawCount = fallback?.length ?? 0;
        if (fbError) throw new Error('Comments unavailable');
        next = [...(fallback ?? [])].reverse().map(c => {
          const author = normalizeJoinedProfile(c.profiles);
          return {
          id: c.id, post_id: c.post_id, author_id: c.profile_id,
          author_name: '',
          author_username: '',
          author_profile_pic: author?.profile_picture_index || 0,
          author_type: author?.type || 'STUDENT',
          content: c.content, created_at: c.created_at,
          isExpert: author?.type === 'EXPERT',
          };
        });
      } else {
        next = [...(data ?? [])].reverse().map(c => ({
          ...c, author_name: '', author_username: '',
          isExpert: c.author_type === 'EXPERT',
        }));
      }
      if (accountRef.current !== owner || commentsRequest.current !== request ||
          selectedPostRef.current !== postId || !await verifiedViewer(owner)) return;
      setHasMoreComments(rawCount >= 200);
      setComments(current => {
        if (!before) return next;
        const seen = new Set(current.map(c => c.id));
        return [...next.filter(c => !seen.has(c.id)), ...current];
      });
    } catch {
      if (accountRef.current === owner && commentsRequest.current === request) {
        setCommentsLoadError(true);
        Alert.alert('Comments unavailable', 'Please try again.');
      }
    } finally {
      if (commentsRequest.current === request) setCommentsLoading(false);
    }
  };

  const addComment = async () => {
    if (commentingLock.current) return;
    const owner = viewerId;
    const postId = selectedPostRef.current;
    const draft = newComment;
    if (!owner || !postId || !studentRegNo || profile?.id !== owner) {
      Alert.alert('Account required', 'Please sign in again before commenting.');
      return;
    }
    const checked = validateCommunityComment(draft);
    if (!checked.ok) {
      Alert.alert('Invalid comment', checked.error);
      return;
    }
    commentingLock.current = true;
    setIsCommenting(true);
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const { data, error } = await supabase.from('post_comment').insert([{
        post_id: postId, profile_id: owner, user_id: studentRegNo,
        content: checked.value, created_at: new Date().toISOString(),
      }]).select('id, profile_id, post_id').maybeSingle();
      if (error || !isConfirmedCommunityCommentInsert(data, owner, postId)) {
        throw new Error('Comment save not confirmed');
      }
      if (accountRef.current !== owner || selectedPostRef.current !== postId) return;
      setNewComment(current => current === draft ? '' : current);
      // No feed invalidation: no comment count is shown on the feed,
      // so refetching every post after a comment only churned the list.
      void fetchComments(postId);
    } catch {
      if (accountRef.current === owner) {
        Alert.alert('Comment not confirmed', 'Your draft is still available. Please try again.');
      }
    } finally {
      commentingLock.current = false;
      setIsCommenting(false);
    }
  };

  const deleteComment = (comment: PostComment) => {
    const owner = viewerId;
    if (!owner || comment.author_id !== owner) return;
    Alert.alert('Delete Comment', 'Are you sure you want to delete your comment?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (deletingComments.current.has(comment.id)) return;
        deletingComments.current.add(comment.id);
        try {
          if (!await verifiedViewer(owner)) throw new Error('Account changed');
          const { data, error } = await supabase.from('post_comment')
            .delete().eq('id', comment.id).eq('profile_id', owner)
            .select('id').maybeSingle();
          if (error || data?.id !== comment.id) {
            throw new Error('Delete not confirmed');
          }
          if (accountRef.current === owner) {
            setComments(current => current.filter(c => c.id !== comment.id));
          }
        } catch {
          if (accountRef.current === owner) {
            Alert.alert('Delete failed', 'Could not confirm that the comment was deleted. Please try again.');
          }
        } finally {
          deletingComments.current.delete(comment.id);
        }
      }},
    ]);
  };

  const deletePost = async (post: CommunityPost) => {
    const owner = viewerId;
    if (!isOwnedCommunityPost(post, owner)) {
      Alert.alert('Not permitted', 'You can only delete your own posts.');
      return;
    }
    Alert.alert('Delete Post', 'Are you sure you want to delete this post?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (!owner || deletingPosts.current.has(post.id)) return;
        deletingPosts.current.add(post.id);
        try {
          if (!await verifiedViewer(owner)) throw new Error('Account changed');
          // Delete an authenticated, owner-scoped post before media cleanup.
          // Server-side FK cascade and RLS must handle its associated comments.
          const { data, error } = await supabase.from('community_post')
            .delete().eq('id', post.id).eq('profile_id', owner)
            .select('id').maybeSingle();
          if (error || !isConfirmedCommunityPostDelete(data, post.id)) {
            throw new Error('Delete not confirmed');
          }
          let mediaCleaned = true;
          if (post.media_url) {
            const mediaPath = getOwnedCommunityMediaPath(post.media_url, owner, SUPABASE_URL);
            if (!mediaPath) {
              mediaCleaned = false;
            } else {
              try {
                const { error: cleanupError } = await supabase.storage.from('media').remove([mediaPath]);
                if (cleanupError) mediaCleaned = false;
              } catch {
                mediaCleaned = false;
              }
            }
          }
          if (accountRef.current === owner) {
            void queryClient.invalidateQueries({ queryKey: ['community_posts', owner] });
            Alert.alert('Post deleted', mediaCleaned
              ? 'Your post was deleted.'
              : 'Post deleted, but media cleanup could not be confirmed.');
          }
        } catch {
          if (accountRef.current === owner) {
            Alert.alert('Delete failed', 'Could not confirm that the post was deleted.');
          }
        } finally {
          deletingPosts.current.delete(post.id);
        }
      }},
    ]);
  };

  const openComments = (post: CommunityPost) => {
    if (!viewerId) return;
    setCommentsOwnerId(viewerId);
    selectedPostRef.current = post.id;
    commentsRequest.current++;
    setComments([]);
    setCommentsLoading(true);
    setCommentsLoadError(false);
    setNewComment('');
    setSelectedPostForComments(post);
    setCommentsModalVisible(true);
    void fetchComments(post.id);
  };

  const closeComments = () => {
    setCommentsOwnerId(null);
    commentsRequest.current++;
    selectedPostRef.current = null;
    setCommentsModalVisible(false);
    setSelectedPostForComments(null);
    setComments([]);
    setCommentsLoading(false);
    setCommentsLoadError(false);
    setNewComment('');
  };

  const visiblePosts = useMemo(
    () => filterBlockedContent(posts, blockedIds, viewerId),
    [posts, blockedIds, viewerId],
  );
  const visibleComments = filterBlockedContent(comments, blockedIds, viewerId);

  // Upar wali photos scroll se pehle hi cache mein lao, taaki
  // Community khulte hi photo turant dikhe, intezaar na ho.
  const prefetchedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const urls = visiblePosts
      .filter((post) => post.media_url && post.media_type === 'image')
      .slice(0, 8)
      .map((post) => post.media_url as string)
      .filter((url) => !prefetchedRef.current.has(url));
    if (!urls.length) return;
    urls.forEach((url) => prefetchedRef.current.add(url));
    void (async () => {
      const signed = await Promise.all(
        urls.map((url) => resolveSignedStorageUrl(url, 'media', COMMUNITY_IMAGE_WIDTH)),
      );
      const ready = signed.filter((url): url is string => !!url);
      if (ready.length) await ExpoImage.prefetch(ready, 'memory-disk').catch(() => false);
    })();
  }, [visiblePosts]);

  const [menuTarget, setMenuTarget] = useState<
    | { kind: 'post'; post: CommunityPost }
    | { kind: 'comment'; comment: PostComment }
    | null
  >(null);
  const openPostMenu = (post: CommunityPost) => {
    if (!viewerId) return;
    setMenuTarget({ kind: 'post', post });
  };
  const openCommentMenu = (comment: PostComment) => {
    if (!viewerId) return;
    setMenuTarget({ kind: 'comment', comment });
  };

  return (
    <View style={{ flex: 1, backgroundColor: 'transparent' }}>
      <LinearGradient colors={Colors.backgroundGradient} locations={Colors.backgroundGradientLocations} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingTop: HEADER_TOP_PADDING,
        paddingBottom: 20,
        borderBottomWidth: 1,
        borderBottomColor: '#E7E4FB',
      }}>
        {/* No back button on Community (Varun): the tab bar below
            is the way out, same as Home. Spacer keeps title centred. */}
        <View style={{ width: 40 }} />

        <Text style={{
          fontSize: 20,
          fontWeight: 'bold',
          color: '#171233',
          textAlign: 'center',
        , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
          Community
        </Text>
        
        <TouchableOpacity
          style={{
            padding: 8,
          }}
          onPress={() => {
            if (!viewerId) return;
            setDraftOwnerId(viewerId);
            setModalVisible(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Create new post"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="add" size={24} color={'#171233'} />
        </TouchableOpacity>
      </View>

      {/* Posts List */}
      <FlatList
        data={visiblePosts}
        onEndReached={() => { if (hasNextPage) void fetchNextPage(); }}
        onEndReachedThreshold={0.5}
        keyExtractor={(item) => item.id}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={
          // Cached posts stay visible on a refresh error; a small
          // banner says they may be out of date instead of hiding it.
          postsError && visiblePosts.length > 0 ? (
            <View style={{
              flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
              backgroundColor: '#FDEBD7', borderRadius: 16,
              marginHorizontal: 16, marginTop: 10, paddingHorizontal: 14, paddingVertical: 8,
            }}>
              <Text style={{ color: '#4338A8', fontSize: 13, flex: 1 }}>
                Could not refresh posts. Showing saved posts.
              </Text>
              <AutoRetry onRetry={() => void refetchPosts()} />
            </View>
          ) : undefined
        }
        renderItem={({ item }) => (
          <View style={{
            backgroundColor: '#F7F0FE',
            marginHorizontal: 16,
            marginVertical: 8,
            borderRadius: 24,
            padding: 16,
            shadowColor: '#8B7AC8',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.1,
            shadowRadius: 4,
            elevation: 3,
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginBottom: 10,
            }}>
              <Image
                source={profilePics[item.author_profile_pic || 0] ?? profilePics[0]}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 24,
                  marginRight: 10,
                  borderWidth: 2,
                  borderColor: '#5B4BC4',
                }}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <ExpertBadge authorType={item.author_type} />
                <Text style={{
                  fontSize: 12,
                  color: '#4B4560',
                }}>
                  {new Date(item.created_at).toLocaleDateString()} • {new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </View>
              {item.pending ? null : item.author_id === session?.user?.id ? (
                <TouchableOpacity activeOpacity={0.85}
                  style={{
                    padding: 8,
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 24,
                    backgroundColor: '#C2436B',
                  }}
                  onPress={() => deletePost(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete your post"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="trash" size={16} color={'#FFFFFF'} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity activeOpacity={0.85}
                  style={{ padding: 8, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 24 }}
                  onPress={() => openPostMenu(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Report or block this post's author"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={20} color={'#4B4560'} />
                </TouchableOpacity>
              )}
            </View>

            {item.pending && (
              <Text style={{
                alignSelf: 'flex-start',
                backgroundColor: '#FDEBD7',
                color: '#4338A8',
                fontSize: 12,
                fontWeight: '700',
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
                overflow: 'hidden',
                marginBottom: 8,
              , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Posting...
              </Text>
            )}

            {!!item.content && (
              <Text style={{
                fontSize: 16,
                color: '#171233',
                marginBottom: 10,
                lineHeight: 22,
              }}>
                {item.content}
              </Text>
            )}

            {!!item.media_url && (
              <View style={{ marginBottom: 10 }}>
                {item.media_type === 'image' ? (
                  <SignedCommunityImage
                      expo
                      uri={item.media_url}
                      style={{
                        width: '78%',
                        aspectRatio: 1,
                        alignSelf: 'center',
                        borderRadius: 20,
                        backgroundColor: '#EFE9FB',
                      }}
                    />
                ) : (
                  <SignedCommunityVideo uri={item.media_url} />
                )}
              </View>
            )}

            <TouchableOpacity activeOpacity={0.85}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: 8,
                minHeight: 44,
                minWidth: 44,
                backgroundColor: '#EFE9FB',
                borderRadius: 24,
                alignSelf: 'flex-start',
              }}
              onPress={() => openComments(item)}
              accessibilityRole="button"
              accessibilityLabel="View comments"
            >
              <Ionicons name="chatbubble-outline" size={16} color={'#5B4BC4'} />
              <Text style={{
                marginLeft: 5,
                color: '#5B4BC4',
                fontSize: 14,
                fontWeight: '600',
              , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Comments
              </Text>
            </TouchableOpacity>
          </View>
        )}
        ListEmptyComponent={
          postsError && !loadingPosts ? (
            <View style={{
              alignItems: 'center',
              padding: 50,
            }}>
              <Text style={{
                color: '#4B4560',
                fontSize: 16,
                textAlign: 'center',
                marginBottom: 16,
              }}>
                Could not load posts. Check your connection and try again.
              </Text>
              <AutoRetry onRetry={() => void refetchPosts()} />
            </View>
          ) : loadingPosts ? <View /> : (
            <View style={{
              alignItems: 'center',
              padding: 50,
            }}>
              <Text style={{
                color: '#4B4560',
                fontSize: 16,
              }}>
                No posts yet. Be the first to share!
              </Text>
            </View>
          )
        }
        contentContainerStyle={{ paddingBottom: GLASS_TAB_BAR_SPACE }}
      />

      {/* Same glass tab bar as Home; Community active. Modals below
          render above it, so comments sheet opens over the bar. */}
      <GlassTabBar
        items={[
          { key: 'home', label: 'Home', icon: 'home', active: false, onPress: () => router.dismissTo('/student/student-home?tab=home' as never) },
          { key: 'mood', label: 'Stats', icon: 'bar-chart', active: false, onPress: () => router.dismissTo('/student/student-home?tab=mood' as never) },
          { key: 'community', label: 'Community', icon: 'people', active: true, onPress: () => {} },
          // Messages tab nahi: home par already Messages button hai.
          ...(profile?.type === 'PEER' ? [{ key: 'peer', label: 'Peer', icon: 'heart-outline' as const, active: false, onPress: () => router.dismissTo('/student/student-home?tab=peer' as never) }] : []),
          { key: 'setting', label: 'Settings', icon: 'settings-outline', active: false, onPress: () => router.replace((studentRegNo ? `/student/student-setting?registration=${studentRegNo}` : '/student/student-setting') as never) },
        ]}
      />

      <Modal statusBarTranslucent navigationBarTranslucent
        animationType="none"
        transparent={true}
        visible={modalVisible && Boolean(viewerId) && draftOwnerId === viewerId}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(23,18,51,0.45)', paddingBottom: commentsKeyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <View style={{
            backgroundColor: '#F7F0FE',
            borderRadius: 24,
            padding: 20,
            width: '90%',
            maxWidth: 500,
          }}>
            <Text style={{
              fontSize: 18,
              fontWeight: 'bold',
              color: '#171233',
              marginBottom: 20,
              textAlign: 'center',
            , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
              Create New Post
            </Text>
            
            <TextInput
              style={{
                borderWidth: 1,
                borderColor: '#E7E4FB',
                borderRadius: 16,
                padding: 15,
                fontSize: 16,
                color: '#171233',
                minHeight: 100,
                textAlignVertical: 'top',
                marginBottom: 20,
              }}
              placeholder="Share your thoughts..."
              placeholderTextColor={'#4B4560'}
              multiline
              value={postText}
              onChangeText={setPostText}
              maxLength={FIELD_LIMITS.communityPost}
            />
            
            {selectedMedia && (
              <CommunityMediaPreview
                media={selectedMedia}
                onRemove={() => setSelectedMedia(null)}
                disabled={isPosting}
              />
            )}
            
            <CommunityMediaSourceButtons
              onGallery={() => pickMedia()}
              onCamera={(kind) => captureMedia(kind)}
              disabled={isPosting}
            />
            <View style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}>
              <TouchableOpacity
                style={{
                  backgroundColor: '#F7F0FE',
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 16,
                  flex: 1,
                  marginRight: 10,
                  alignItems: 'center',
                }}
                onPress={() => setModalVisible(false)}
              >
                <Text style={{
                  color: '#171233',
                  fontSize: 16,
                  fontWeight: '600',
                , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  Cancel
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={{
                  backgroundColor: '#5B4BC4',
                  paddingHorizontal: 20,
                  paddingVertical: 12,
                  borderRadius: 16,
                  flex: 1,
                  marginLeft: 10,
                  alignItems: 'center',
                  opacity: isPosting ? 0.6 : 1,
                }}
                onPress={createPost}
                disabled={isPosting}
              >
                <Text style={{
                  color: '#FFFFFF',
                  fontSize: 16,
                  fontWeight: '600',
                , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                  {isPosting ? 'Posting...' : 'Post'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Comments Modal */}
      <Modal statusBarTranslucent navigationBarTranslucent
        animationType="slide"
        transparent={true}
        visible={commentsModalVisible && Boolean(viewerId) && commentsOwnerId === viewerId}
        onRequestClose={closeComments}
      >
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: 'rgba(23,18,51,0.45)', paddingBottom: commentsKeyboardInset }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={{
            flex: 1,
            marginTop: HEADER_TOP_PADDING,
            backgroundColor: '#F7F0FE',
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
          }}>
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 20,
              borderBottomWidth: 1,
              borderBottomColor: '#E7E4FB',
            }}>
              <Text style={{
                fontSize: 18,
                fontWeight: 'bold',
                color: '#171233',
              , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>
                Comments
              </Text>
              <TouchableOpacity
                onPress={closeComments}
                style={{ padding: 5, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                accessibilityRole="button"
                accessibilityLabel="Close comments"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={24} color={'#171233'} />
              </TouchableOpacity>
            </View>

            {selectedPostForComments && (
              <View style={{
                padding: 20,
                borderBottomWidth: 1,
                borderBottomColor: '#E7E4FB',
              }}>
                <View style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 10,
                }}>
                  <Image
                    source={profilePics[selectedPostForComments.author_profile_pic || 0] ?? profilePics[0]}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 20,
                      marginRight: 10,
                      borderWidth: 1,
                      borderColor: '#5B4BC4',
                    }}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <ExpertBadge authorType={selectedPostForComments.author_type} />
                    <Text style={{
                      fontSize: 12,
                      color: '#4B4560',
                    }}>
                      {new Date(selectedPostForComments.created_at).toLocaleDateString()} • {new Date(selectedPostForComments.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
                {!!selectedPostForComments.content && (
                  <Text style={{
                    fontSize: 14,
                    color: '#171233',
                    lineHeight: 20,
                  }}>
                    {selectedPostForComments.content}
                  </Text>
                )}
              </View>
            )}

            <FlatList
              data={visibleComments}
              keyboardShouldPersistTaps="handled"
              keyExtractor={(item) => item.id}
              ListHeaderComponent={hasMoreComments && comments.length > 0 ? (
                <TouchableOpacity
                  onPress={() => {
                    if (selectedPostForComments && comments[0]) {
                      void fetchComments(selectedPostForComments.id, comments[0].created_at);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="View older comments"
                  style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 }}
                >
                  {commentsLoading
                    ? <ActivityIndicator color="#5B4BC4" accessibilityLabel="Loading older comments" />
                    : <Text style={{ color: '#5B4BC4', fontWeight: '700', fontSize: 14 , flexShrink: 1 }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} maxFontSizeMultiplier={1.15}>View older comments</Text>}
                </TouchableOpacity>
              ) : undefined}
              renderItem={({ item }) => (
                <View style={{
                  padding: 15,
                  borderBottomWidth: 1,
                  borderBottomColor: '#FDF7FF',
                  backgroundColor: item.isExpert ? '#F6F0FC' : '#FFFFFF',
                }}>
                  <View style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    marginBottom: 5,
                  }}>
                    <Image
                      source={profilePics[item.author_profile_pic || 0] ?? profilePics[0]}
                      style={{
                        width: 25,
                        height: 25,
                        borderRadius: 16.5,
                        marginRight: 8,
                        borderWidth: 1,
                        borderColor: item.isExpert ? '#8B7AC8' : '#B3A6E6',
                      }}
                    />
                    <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                      <Text style={{
                        fontSize: 12,
                        color: '#4B4560',
                      }}>
                        {new Date(item.created_at).toLocaleDateString()} • {new Date(item.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <Text style={{
                      fontSize: 14,
                      color: '#171233',
                      lineHeight: 18,
                      marginLeft: 33,
                      flex: 1,
                    }}>
                      {item.content}
                    </Text>
                    {item.author_id !== viewerId ? (
                      <TouchableOpacity
                        style={{ padding: 6, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => openCommentMenu(item)}
                        accessibilityRole="button"
                        accessibilityLabel="Report or block this comment's author"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="ellipsis-horizontal" size={18} color={'#4B4560'} />
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        style={{ padding: 6, minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        onPress={() => deleteComment(item)}
                        accessibilityRole="button"
                        accessibilityLabel="Delete your comment"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="trash-outline" size={18} color={'#C2436B'} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
              ListEmptyComponent={
                <View style={{
                  padding: 20,
                  alignItems: 'center',
                }}>
                  {commentsLoading ? null : commentsLoadError ? (
                    <>
                      <Text style={{ color: '#4B4560', fontSize: 14, textAlign: 'center', marginBottom: 8 }}>
                        Could not load comments. Check your connection and try again.
                      </Text>
                      <AutoRetry onRetry={() => {
                          if (selectedPostForComments) void fetchComments(selectedPostForComments.id);
                        }} />
                    </>
                  ) : (
                    <Text style={{
                      color: '#4B4560',
                      fontSize: 14,
                    }}>
                      No comments yet. Be the first to comment!
                    </Text>
                  )}
                </View>
              }
              contentContainerStyle={{ flexGrow: 1 }}
            />

            <View style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              marginHorizontal: 18,
              // Keyboard khula ho to inset hi jagah deta hai; band ho
              // to navigation/gesture bar ke upar floating input rakho.
              marginBottom: commentsKeyboardInset > 0 ? 12 : Math.max(safeInsets.bottom, 12),
              padding: 8,
              borderWidth: 1,
              borderColor: '#E7E4FB',
              borderRadius: 32,
              backgroundColor: '#F7F0FE',
              elevation: 2,
              shadowColor: '#8B7AC8',
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.12,
              shadowRadius: 4,
            }}>
              <TextInput
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: '#E7E4FB',
                  borderRadius: 24,
                  paddingHorizontal: 15,
                  paddingVertical: 10,
                  fontSize: 14,
                  color: '#171233',
                  marginRight: 10,
                  maxHeight: 80,
                }}
                placeholder="Write a comment..."
                placeholderTextColor={'#4B4560'}
                value={newComment}
                onChangeText={setNewComment}
                maxLength={FIELD_LIMITS.communityComment}
                multiline
              />
              <TouchableOpacity activeOpacity={0.85}
                style={{
                  backgroundColor: '#5B4BC4',
                  borderRadius: 24,
                  paddingHorizontal: 20,
                  paddingVertical: 10,
                  minHeight: 44,
                  minWidth: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: isCommenting ? 0.6 : 1,
                }}
                onPress={addComment}
                disabled={isCommenting}
                accessibilityRole="button"
                accessibilityLabel="Send comment"
                accessibilityState={{ disabled: isCommenting, busy: isCommenting }}
              >
                <Ionicons name="send" size={16} color={'#FFFFFF'} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <PostMenuSheet
        visible={menuTarget !== null}
        title={menuTarget?.kind === 'comment' ? 'Comment options' : 'Post options'}
        onClose={() => setMenuTarget(null)}
        actions={menuTarget && viewerId ? [
          {
            key: 'report',
            label: menuTarget.kind === 'comment' ? 'Report comment' : 'Report post',
            icon: 'flag-outline',
            onPress: () => promptReport(menuTarget.kind === 'comment'
              ? { reporterId: viewerId, targetType: 'comment', targetId: menuTarget.comment.id, reportedUserId: menuTarget.comment.author_id }
              : { reporterId: viewerId, targetType: 'post', targetId: menuTarget.post.id, reportedUserId: menuTarget.post.author_id }),
          },
          {
            key: 'block', label: 'Block author', icon: 'ban-outline', destructive: true,
            onPress: () => promptBlock(
              'this user',
              () => {
                void block(menuTarget.kind === 'comment' ? menuTarget.comment.author_id : menuTarget.post.author_id)
                  .then((ok) => Alert.alert(
                    ok ? 'User blocked' : 'Block not fully saved',
                    ok
                      ? 'You will not be able to send them new messages until you unblock them.'
                      : 'The block could not be saved to your account. It may only apply on this device; please try again later.',
                  ));
              },
            ),
          },
        ] : []}
      />
      <ReportReasonHost />
    </View>
  );
}

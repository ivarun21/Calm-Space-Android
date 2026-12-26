import { recordAudit } from '@/lib/integrity';
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { verifyActiveAdminAccount } from '@/lib/adminAccountSafety';
import { CommunityPost, PostComment } from '@/types/Community';
import {
  friendlyCommunityMediaError,
  uploadCommunityMedia,
  type CommunityMediaSelection,
} from '@/lib/communityMedia';
import {
  confirmPostInList,
  makeOptimisticPost,
  makeOptimisticPostId,
  prependPostToList,
  removePostFromList,
} from '@/lib/communityOptimistic';
import { Alert } from '@/lib/appAlert';
import { subscribeWithResubscribe, uniqueChannelName } from '@/lib/realtimeChannel';
import { requestEventPush } from '@/lib/notificationService';
import { FEED_MAX_POSTS, mergePages, pageRange, PAGE_SIZE, trimFeed } from '@/lib/pagination';
import {
  isValidAdminCommunityPost,
  isValidAdminCommunityComment,
  isConfirmedCommunityWrite,
  isConfirmedCommunityDelete,
  isActiveAdminCommunityViewer,
} from '@/lib/adminCommunitySafety';

type PostMedia = CommunityMediaSelection | null;

type PostsLoad =
  | { kind: 'noop' }
  | { kind: 'ok' | 'error' | 'blocked'; viewer: string; requestSeq: number;
      page: number; silent: boolean; posts?: CommunityPost[] };

export const useAdminCommunity = (activeTab: string = 'BuddyConnect') => {
  const { session } = useAuth();
  const accountId = session?.user.id ?? null;
  const currentAccount = useRef<string | null>(accountId);
  const currentTab = useRef(activeTab);
  useLayoutEffect(() => { currentAccount.current = accountId; }, [accountId]);
  useLayoutEffect(() => { currentTab.current = activeTab; }, [activeTab]);

  const mutationLocks = useRef(new Set<string>());
  const selectedPostIdRef = useRef<string | null>(null);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [postsOwner, setPostsOwner] = useState<string | null>(null);
  const postsOwnerRef = useRef<string | null>(null);
  useLayoutEffect(() => { postsOwnerRef.current = postsOwner; }, [postsOwner]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const fetchPostsSeq = useRef(0);
  const [postsPage, setPostsPage] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsOwner, setCommentsOwner] = useState<string | null>(null);
  const commentsOwnerRef = useRef<string | null>(null);
  const [commentsPostId, setCommentsPostId] = useState<string | null>(null);
  const commentsPostIdRef = useRef<string | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const fetchCommentsSeq = useRef(0);

  const activeFor = useCallback((viewer: string | null): viewer is string =>
    isActiveAdminCommunityViewer(viewer, currentAccount.current), []);

  const verifyViewer = useCallback(async (viewer: string | null) =>
    activeFor(viewer) && await verifyActiveAdminAccount(viewer), [activeFor]);

  const lock = (key: string) => {
    if (mutationLocks.current.has(key)) return false;
    mutationLocks.current.add(key);
    return true;
  };
  const unlock = (key: string) => { mutationLocks.current.delete(key); };

  const clearComments = useCallback(() => {
    selectedPostIdRef.current = null;
    setSelectedPostId(null);
    fetchCommentsSeq.current += 1;
    setComments([]);
    setCommentsOwner(null);
    commentsOwnerRef.current = null;
    setCommentsPostId(null);
    commentsPostIdRef.current = null;
    setCommentsError(null);
    setLoadingComments(false);
  }, []);

  const loadPosts = useCallback(async (page = 0, silent = false): Promise<PostsLoad> => {
    const viewer = accountId;
    if (!viewer || currentTab.current !== 'BuddyConnect') return { kind: 'noop' };
    // Only the latest fetch may publish: a slow earlier fetch must
    // not overwrite a newer list, error, or loading state.
    const requestSeq = ++fetchPostsSeq.current;
    const isCurrent = () => fetchPostsSeq.current === requestSeq;
    try {
      if (!await verifyViewer(viewer)) {
        return { kind: 'blocked', viewer, requestSeq, page, silent };
      }
      const [from, to] = pageRange(page);
      const { data, error } = await supabase
        .from('community_feed')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to);

      let nextPosts: CommunityPost[];
      if (error) {
        // Legacy database fallback, still gated by the same admin identity.
        const { data: legacy, error: legacyError } = await supabase
          .from('community_post')
          .select('*, profiles(name, username, profile_picture_index, type)')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (legacyError) throw new Error('Community posts unavailable');
        nextPosts = (legacy || []).map(post => ({
          ...post,
          author_name: post.profiles?.name || post.profiles?.username || 'User',
          author_username: post.profiles?.username || post.profiles?.name || 'User',
          author_profile_pic: post.profiles?.profile_picture_index || 0,
          author_type: post.profiles?.type || 'STUDENT',
          author_id: post.profile_id || post.user_id,
        }));
      } else {
        nextPosts = data || [];
      }

      if (!isCurrent() || !activeFor(viewer) || currentTab.current !== 'BuddyConnect' ||
          !await verifyViewer(viewer) || !isCurrent()) {
        return { kind: 'blocked', viewer, requestSeq, page, silent };
      }
      return { kind: 'ok', viewer, requestSeq, page, silent, posts: nextPosts };
    } catch {
      return { kind: 'error', viewer, requestSeq, page, silent };
    }
  }, [accountId, activeFor, verifyViewer]);

  const applyPosts = useCallback((result: PostsLoad) => {
    if (result.kind === 'noop') return;
    const { viewer, requestSeq, page, silent } = result;
    const isCurrent = () => fetchPostsSeq.current === requestSeq;
    if (result.kind === 'ok' && result.posts &&
        isCurrent() && activeFor(viewer) && currentTab.current === 'BuddyConnect') {
      const nextPosts = result.posts;
      setPosts((prev) => trimFeed(page === 0 ? nextPosts : mergePages([prev, nextPosts])));
      setPostsPage(page);
      // 200-post memory limit ke baad aur purane posts nahi laate.
      setHasMorePosts(nextPosts.length >= PAGE_SIZE &&
        (page + 1) * PAGE_SIZE < FEED_MAX_POSTS);
      setPostsOwner(viewer);
      setPostsError(null);
    } else if (result.kind === 'error' && isCurrent() && activeFor(viewer)) {
      // A failed refresh keeps the list already on screen (for
      // example the refetch after an edit); it never wipes it.
      // Only a first load for this account starts empty, and the
      // error is shown with a Retry instead of "No posts yet".
      if (postsOwnerRef.current !== viewer) {
        setPosts([]);
        setPostsOwner(null);
      }
      // Auto-refresh fail ho to rakhi hui list par error na
      // chipke; agli baar apne aap phir koshish hogi.
      if (!silent || postsOwnerRef.current !== viewer) {
        setPostsError('Posts could not be loaded. Please check your connection and try again.');
      }
    }
    if (isCurrent() && activeFor(viewer)) setLoadingPosts(false);
  }, [activeFor]);

  const fetchPosts = useCallback(async (page = 0, silent = false) => {
    // Peeche wala auto-refresh chup chaap ho: spinner na ghume,
    // screen par rakhi list waisi hi dikhti rahe.
    if (!silent && accountId && currentTab.current === 'BuddyConnect') {
      setLoadingPosts(true);
      setPostsError(null);
    }
    applyPosts(await loadPosts(page, silent));
  }, [accountId, loadPosts, applyPosts]);

  const fetchComments = useCallback(async (postId: string) => {
    const viewer = accountId;
    selectedPostIdRef.current = postId;
    setSelectedPostId(postId);
    const requestSeq = ++fetchCommentsSeq.current;
    const isCurrent = () =>
      fetchCommentsSeq.current === requestSeq && selectedPostIdRef.current === postId;
    // A refetch for the same post (after adding a comment) keeps
    // the list already on screen; only a different post starts
    // empty, so one post's comments never show under another.
    const preserving = Boolean(viewer) &&
      commentsPostIdRef.current === postId && commentsOwnerRef.current === viewer;
    if (!preserving) {
      setComments([]);
      setCommentsOwner(null);
      commentsOwnerRef.current = null;
      setCommentsPostId(null);
      commentsPostIdRef.current = null;
    }
    setCommentsError(null);
    if (!viewer || !postId) {
      setLoadingComments(false);
      if (postId) setCommentsError('Comments could not be loaded. Please try again.');
      return;
    }
    setLoadingComments(true);
    try {
      if (!await verifyViewer(viewer)) return;
      // Newest first so the 200 limit keeps the newest comments
      // reachable; reversed below for oldest-to-newest display.
      const { data, error } = await supabase
        .from('community_comments')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: false })
        .limit(200);

      let nextComments: PostComment[];
      if (error) {
        const { data: legacy, error: legacyError } = await supabase
          .from('post_comment')
          .select('*, profiles(name, username, profile_picture_index, type)')
          .eq('post_id', postId)
          .order('created_at', { ascending: false })
          .limit(200);
        if (legacyError) throw new Error('Community comments unavailable');
        nextComments = (legacy || []).map(comment => ({
          ...comment,
          author_name: comment.profiles?.name || comment.profiles?.username || 'User',
          author_username: comment.profiles?.username || comment.profiles?.name || 'User',
          author_profile_pic: comment.profiles?.profile_picture_index || 0,
          author_type: comment.profiles?.type || 'STUDENT',
          isExpert: comment.profiles?.type === 'EXPERT',
          author_id: comment.profile_id || comment.user_id,
        }));
      } else {
        nextComments = (data || []).map(comment => ({
          ...comment,
          isExpert: comment.author_type === 'EXPERT',
        }));
      }
      if (!isCurrent() || !activeFor(viewer) ||
          !await verifyViewer(viewer) || !isCurrent()) return;
      nextComments.reverse();
      setComments(nextComments);
      setCommentsOwner(viewer);
      commentsOwnerRef.current = viewer;
      setCommentsPostId(postId);
      commentsPostIdRef.current = postId;
      setCommentsError(null);
    } catch {
      if (isCurrent() && activeFor(viewer)) {
        // Keep the previous list on a failed refetch; only a
        // first load for this post stays empty, with the error
        // and a Retry shown instead of "No comments yet".
        if (!preserving) {
          setComments([]);
          setCommentsOwner(null);
          commentsOwnerRef.current = null;
          setCommentsPostId(null);
          commentsPostIdRef.current = null;
        }
        setCommentsError('Comments could not be loaded. Please check your connection and try again.');
      }
    } finally {
      if (isCurrent() && activeFor(viewer)) setLoadingComments(false);
    }
  }, [accountId, activeFor, verifyViewer]);

  /** Optimistic like the other roles: the post appears at once and
   * the caller closes the composer immediately; the temporary row is
   * swapped for the confirmed one, or removed on failure so the
   * caller can restore the draft. Admin author detail stays visible. */
  const createPost = async (
    text: string,
    media: PostMedia,
    adminId: string,
    author?: { name?: string; profilePic?: number },
  ): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !isActiveAdminCommunityViewer(adminId, viewer) ||
        !isValidAdminCommunityPost(text, Boolean(media))) return false;
    const key = 'post:create';
    if (!lock(key)) return false;
    setIsPosting(true);
    const tempId = makeOptimisticPostId();
    const optimistic = makeOptimisticPost({
      id: tempId,
      authorId: viewer,
      authorName: author?.name || 'Support Team',
      authorUsername: author?.name || 'Support Team',
      authorProfilePic: author?.profilePic ?? 0,
      authorType: 'ADMIN',
      content: text.trim(),
      media,
    });
    setPosts((prev) => prependPostToList(prev, optimistic));
    setPostsOwner(viewer);
    try {
      if (!await verifyViewer(viewer)) throw new Error('Account changed');
      const mediaUrl = media
        ? await uploadCommunityMedia(media.uri, media.type, viewer, verifyViewer, media)
        : null;
      if (!await verifyViewer(viewer)) throw new Error('Account changed');
      // created_at server ka default lagega, phone ki ghadi nahi.
      const { data, error } = await supabase.from('community_post').insert([{
        profile_id: viewer,
        content: text.trim(),
        media_url: mediaUrl,
        media_type: media?.type || null,
      }]).select('id, created_at').maybeSingle();
      if (error || !data || !isConfirmedCommunityWrite(data)) {
        throw new Error('Post save not confirmed');
      }
      if (!activeFor(viewer)) return false;
      setPosts((prev) => confirmPostInList(prev, tempId, {
        ...optimistic, id: data.id, media_url: mediaUrl,
        created_at: typeof data.created_at === 'string' && data.created_at
          ? data.created_at : optimistic.created_at,
      }));
      // Nayi post ka notification sabko, app band ho tab bhi.
      void requestEventPush('community_post', String(data.id));
      return true;
    } catch (error) {
      if (activeFor(viewer)) {
        setPosts((prev) => removePostFromList(prev, tempId));
        Alert.alert(
          'Post not saved',
          media
            ? `${friendlyCommunityMediaError(error)} Your draft is still available.`
            : 'Your post could not be published. Your draft is still available.',
        );
      }
      return false;
    } finally {
      unlock(key);
      if (activeFor(viewer)) setIsPosting(false);
    }
  };

  const deletePost = async (postId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !postId) return false;
    const key = 'post:delete:' + postId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('community_post')
        .delete().eq('id', postId).select('id').maybeSingle();
      if (error || !activeFor(viewer)) return false;
      // No row back means it was already gone: that is the result
      // the admin asked for, so remove it here and succeed.
      if (data && !isConfirmedCommunityDelete(data, postId)) return false;
      setPosts(prev => prev.filter(post => post.id !== postId));
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  const updatePost = async (
    postId: string, text: string, media: PostMedia, existingMediaUrl: string | null,
  ): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !postId || !isValidAdminCommunityPost(text, Boolean(media))) return false;
    const key = 'post:update:' + postId;
    if (!lock(key)) return false;
    setIsPosting(true);
    try {
      if (!await verifyViewer(viewer)) return false;
      let mediaUrl = existingMediaUrl;
      let mediaType: 'image' | 'video' | null = media?.type ?? null;
      if (media && media.uri !== existingMediaUrl) {
        if (!viewer) return false;
        mediaUrl = await uploadCommunityMedia(media.uri, media.type, viewer, verifyViewer, media);
      } else if (!media) {
        mediaUrl = null;
        mediaType = null;
      }
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('community_post').update({
        content: text.trim(),
        media_url: mediaUrl,
        media_type: mediaType,
      }).eq('id', postId).select('id').maybeSingle();
      if (error || !isConfirmedCommunityWrite(data)) return false;
      if (!activeFor(viewer)) return false;
      void fetchPosts();
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
      if (activeFor(viewer)) setIsPosting(false);
    }
  };

  const addComment = async (postId: string, text: string, adminId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!postId || !isActiveAdminCommunityViewer(adminId, viewer) ||
        !isValidAdminCommunityComment(text)) return false;
    const key = 'comment:add:' + postId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('post_comment').insert([{
        post_id: postId,
        profile_id: viewer,
        content: text.trim(),
        created_at: new Date().toISOString(),
      }]).select('id, post_id').maybeSingle();
      if (error || !isConfirmedCommunityWrite(data, postId) || !activeFor(viewer)) return false;
      void recordAudit('community.comment', 'community_post', postId, {});
      if (selectedPostIdRef.current === postId) void fetchComments(postId);
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  const deleteComment = async (commentId: string, postId: string): Promise<boolean> => {
    const viewer = accountId;
    if (!viewer || !commentId || !postId) return false;
    const key = 'comment:delete:' + commentId;
    if (!lock(key)) return false;
    try {
      if (!await verifyViewer(viewer)) return false;
      const { data, error } = await supabase.from('post_comment')
        .delete().eq('id', commentId).eq('post_id', postId)
        .select('id').maybeSingle();
      if (error || !activeFor(viewer)) return false;
      // Already gone counts as deleted (see deletePost above).
      if (data && !isConfirmedCommunityDelete(data, commentId)) return false;
      // Remove it here at once; no refetch that could fail and
      // disturb the list already on screen.
      if (selectedPostIdRef.current === postId) {
        setComments(prev => prev.filter(comment => comment.id !== commentId));
      }
      return true;
    } catch {
      return false;
    } finally {
      unlock(key);
    }
  };

  // Tab/account badalte hi purani list screen se hata do; fetch
  // effect neeche sirf request shuru karta hai.
  const feedKey = `${activeTab}|${accountId ?? ''}`;
  const [prevFeedKey, setPrevFeedKey] = useState<string | null>(null);
  if (feedKey !== prevFeedKey) {
    setPrevFeedKey(feedKey);
    setPosts([]);
    setPostsOwner(null);
    setPostsError(null);
    setComments([]);
    setCommentsOwner(null);
    setCommentsPostId(null);
    setCommentsError(null);
    setSelectedPostId(null);
    setLoadingComments(false);
    setLoadingPosts(activeTab === 'BuddyConnect' && Boolean(accountId));
  }

  useEffect(() => {
    fetchPostsSeq.current += 1;
    fetchCommentsSeq.current += 1;
    selectedPostIdRef.current = null;
    commentsOwnerRef.current = null;
    commentsPostIdRef.current = null;
    if (activeTab === 'BuddyConnect' && accountId) {
      void loadPosts().then(applyPosts);
    }
  }, [activeTab, accountId, loadPosts, applyPosts]);

  // Nayi post apne aap dikhe, refresh dabana na pade: doosre
  // panels ki tarah realtime par feed dobara bharo, aur realtime
  // kabhi band/miss ho jaye to har 45 second ka poll fallback.
  useEffect(() => {
    if (activeTab !== 'BuddyConnect' || !accountId) return;
    const viewer = accountId;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (currentAccount.current === viewer && currentTab.current === 'BuddyConnect') {
        void fetchPosts(0, true);
      }
    };
    const stopRealtime = subscribeWithResubscribe(
      () => supabase
        .channel(uniqueChannelName('admin_community_posts_' + viewer))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'community_post' },
          () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(refresh, 800);
          }),
      (channel) => supabase.removeChannel(channel),
      (status) => {
        // Reconnect par beech ke post changes ke liye ek baar refresh.
        if (status === 'SUBSCRIBED') refresh();
      },
    );
    const pollTimer = setInterval(refresh, 45_000);
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(pollTimer);
      stopRealtime();
    };
  }, [activeTab, accountId, fetchPosts]);

  return {
    posts: postsOwner === accountId && activeTab === 'BuddyConnect' ? posts : [],
    loadingPosts,
    postsError: activeTab === 'BuddyConnect' ? postsError : null,
    isPosting,
    comments: commentsOwner === accountId && commentsPostId === selectedPostId ? comments : [],
    loadingComments,
    commentsError,
    fetchPosts,
    loadMorePosts: () => { if (hasMorePosts && !loadingPosts) void fetchPosts(postsPage + 1); },
    hasMorePosts,
    createPost,
    deletePost,
    updatePost,
    fetchComments,
    clearComments,
    addComment,
    deleteComment,
  };
};

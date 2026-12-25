import { useLayoutEffect, useRef } from 'react';

import { supabase, SUPABASE_URL } from '@/lib/supabase';
import { recordAudit } from '@/lib/integrity';
import { useAuth } from '@/providers/AuthProvider';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { FEED_MAX_PAGES, mergePages, nextPageParam, pageRange } from '@/lib/pagination';
import type { CommunityPost, PostComment } from '@/types/Community';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { filterBlockedContent } from '@/lib/userSafety';
import {
  isOwnedCommunityPost, isConfirmedCommunityPostDelete,
  isConfirmedCommunityPostInsert, isConfirmedCommunityCommentInsert,
  isValidCommunityPostText, isValidCommunityText,
  getOwnedCommunityMediaPath, normalizeJoinedProfile,
} from '@/lib/communitySafety';
import {
  friendlyCommunityMediaError,
  uploadCommunityMedia,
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
import { Alert } from '@/lib/appAlert';
import { requestEventPush } from '@/lib/notificationService';

/** Community feed for the signed-in expert. Must not expose stale account data.
 * Database RLS remains responsible for reads and writes server-side. */
export const useCommunity = (userRegNo: string | undefined, enabled: boolean = true) => {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const activeAccount = useRef(viewerId);
  // Layout effect: query/async callbacks run after commit, so they
  // always see the account from the latest render.
  useLayoutEffect(() => {
    activeAccount.current = viewerId;
  }, [viewerId]);
  const deleting = useRef(new Set<string>());
  const posting = useRef(false);
  const commenting = useRef(false);
  const queryClient = useQueryClient();
  const { blockedIds } = useBlockedUsers(viewerId);

  // Har query/post par server se getUser() bulana slow tha aur
  // account jaanch asal me session + RLS se hoti hai. Yahan sirf
  // ye pakka karo ki screen ab bhi usi account par hai jiske
  // liye kaam shuru hua tha.
  const verifiedViewer = async (expectedId: string) =>
    activeAccount.current === expectedId;

  const { data: postPages, isLoading: loadingPosts, isError: postsError, refetch: refetchPosts, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['community_posts', viewerId],
    // Expert home par community tab khule tabhi feed laao: pehle
    // home khulte hi feed fetch hoti thi chahe tab khule hi na.
    // Cache me padi feed band gate par bhi dikhti rehti hai.
    enabled: Boolean(viewerId) && enabled,
    initialPageParam: 0,
    // Memory limit: sabse taaza 200 posts (10 pages) se zyada
    // phone par nahi rehte, chahe feed kitna bhi bada ho.
    maxPages: FEED_MAX_PAGES,
    getNextPageParam: (lastPage: CommunityPost[], allPages: CommunityPost[][]) => nextPageParam(lastPage.length, allPages.length),
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      if (!viewerId || !await verifiedViewer(viewerId)) {
        throw new Error('Community login required');
      }
      const [from, to] = pageRange(pageParam);
      const { data, error } = await supabase
        .from('community_feed')
        .select('id, author_id, author_name, author_username, author_profile_pic, author_type, content, media_url, media_type, created_at')
        .order('created_at', { ascending: false })
        .range(from, to);

      let nextPosts: CommunityPost[];
      if (error) {
        // Keep legacy database compatibility, but never return joined profile
        // internals or the unrestricted community_post row to screen components.
        const { data: legacy, error: legacyError } = await supabase
          .from('community_post')
          .select('id, profile_id, user_id, content, media_url, media_type, created_at, profiles(name, username, profile_picture_index, type)')
          .order('created_at', { ascending: false })
          .range(from, to);
        if (legacyError) throw new Error('Community posts unavailable');
        nextPosts = (legacy ?? []).map(post => {
          const author = normalizeJoinedProfile(post.profiles);
          return {
          id: post.id,
          author_id: post.profile_id || post.user_id,
          author_name: author?.name || author?.username || 'User',
          author_username: author?.username || author?.name || 'User',
          author_profile_pic: author?.profile_picture_index || 0,
          author_type: author?.type || 'STUDENT',
          content: post.content,
          media_url: post.media_url,
          media_type: post.media_type,
          created_at: post.created_at,
          };
        });
      } else {
        nextPosts = (data ?? []) as CommunityPost[];
      }
      if (!await verifiedViewer(viewerId)) {
        throw new Error('Community account changed');
      }
      return nextPosts;
    },
    staleTime: 1000 * 60 * 5,
  });

  const posts = mergePages(postPages?.pages ?? []);

  const deletePost = async (postId: string): Promise<boolean> => {
    const viewer = viewerId;
    const post = posts.find(item => item.id === postId);
    if (!viewer || !postId || !isOwnedCommunityPost(post, viewer)) {
      Alert.alert('Not permitted', 'You can only delete your own posts.');
      return false;
    }
    if (deleting.current.has(postId)) return false;
    deleting.current.add(postId);
    try {
      if (!await verifiedViewer(viewer)) throw new Error('Account changed');
      const { data, error } = await supabase
        .from('community_post')
        .delete()
        .eq('id', postId)
        .eq('profile_id', viewer)
        .select('id')
        .maybeSingle();
      if (error || !isConfirmedCommunityPostDelete(data, postId)) {
        throw new Error('Deletion not confirmed');
      }
      if (!await verifiedViewer(viewer)) return false;
      await queryClient.invalidateQueries({ queryKey: ['community_posts', viewer] });
      return true;
    } catch {
      if (activeAccount.current === viewer) {
        Alert.alert('Deletion failed', 'The post could not be confirmed as deleted. Please try again.');
      }
      return false;
    } finally {
      deleting.current.delete(postId);
    }
  };


  /** Create a post as the signed-in viewer (expert community add-post).
   * Optimistic: the post shows in the feed at once (the caller closes
   * the composer immediately, so nothing shakes while it saves), then
   * the temporary row is swapped for the confirmed server row. On
   * failure the row is removed and false lets the caller restore the
   * draft. Author name/detail stays visible in expert community. */
  const createPost = async (
    text: string,
    media: CommunityMediaSelection | null,
    author?: { name?: string; username?: string; profilePic?: number; type?: string },
  ): Promise<boolean> => {
    const owner = viewerId;
    const draft = text.trim();
    if (posting.current) return false;
    if (!owner || !userRegNo) {
      Alert.alert('Account required', 'Please sign in again before creating a post.');
      return false;
    }
    if (!isValidCommunityPostText(draft, Boolean(media))) {
      Alert.alert('Invalid post', 'Add text or media, up to 5000 characters.');
      return false;
    }
    posting.current = true;
    const tempId = makeOptimisticPostId();
    const optimistic = makeOptimisticPost({
      id: tempId,
      authorId: owner,
      authorName: author?.name || 'You',
      authorUsername: author?.username || author?.name || 'You',
      authorProfilePic: author?.profilePic ?? 0,
      authorType: author?.type || 'EXPERT',
      content: draft,
      media,
    });
    queryClient.setQueryData<CommunityPages>(
      ['community_posts', owner],
      (data) => prependOptimisticPost(data, optimistic),
    );
    let uploadedMediaUrl: string | null = null;
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const mediaUrl = media
        ? await uploadCommunityMedia(media.uri, media.type, owner, verifiedViewer, media)
        : null;
      uploadedMediaUrl = mediaUrl;
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      // created_at server ka default lagega: phone ki ghadi galat
      // ho to post feed me galat jagah/time par dikhti thi.
      const { data, error } = await supabase.from('community_post').insert([{
        profile_id: owner,
        user_id: userRegNo,
        content: draft,
        media_url: mediaUrl,
        media_type: media?.type || null,
      }]).select('id, profile_id, created_at').maybeSingle();
      if (error || !data || !isConfirmedCommunityPostInsert(data, owner)) {
        throw new Error('Post save not confirmed');
      }
      queryClient.setQueryData<CommunityPages>(
        ['community_posts', owner],
        (data2) => confirmOptimisticPost(data2, tempId, {
          ...optimistic, id: data.id, media_url: mediaUrl,
          created_at: typeof data.created_at === 'string' && data.created_at
            ? data.created_at : optimistic.created_at,
        }),
      );
      void recordAudit('community.post', 'community_post', String(data.id), {});
      // Nayi post ka notification sabko, app band ho tab bhi.
      void requestEventPush('community_post', String(data.id));
      return true;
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
        (data) => removeOptimisticPost(data, tempId),
      );
      if (activeAccount.current === owner) {
        Alert.alert(
          'Post not saved',
          media
            ? `${friendlyCommunityMediaError(error)} Your draft is still available.`
            : 'Could not confirm the post was saved. Your draft is still available.',
        );
      }
      return false;
    } finally {
      posting.current = false;
    }
  };

  /** Comments for one post, blocked authors hidden. Null on failure. */
  const fetchComments = async (postId: string, before?: string): Promise<PostComment[] | null> => {
    const owner = viewerId;
    if (!owner || !postId) return null;
    try {
      if (!await verifiedViewer(owner)) return null;
      // Page-page karke comments: pehle latest 200, before dekar purane
      // aur. Hard limit nahi, poori history khulti hai.
      let commentsQuery = supabase.from('community_comments')
        .select('id, post_id, author_id, author_name, author_username, author_profile_pic, author_type, content, created_at').eq('post_id', postId);
      if (before) commentsQuery = commentsQuery.lt('created_at', before);
      const { data, error } = await commentsQuery
        .order('created_at', { ascending: false }).limit(200);
      let next: PostComment[];
      if (error) {
        let fallbackQuery = supabase
          .from('post_comment')
          .select('id, post_id, profile_id, content, created_at, profiles(name, username, profile_picture_index, type)')
          .eq('post_id', postId);
        if (before) fallbackQuery = fallbackQuery.lt('created_at', before);
        const { data: fallback, error: fallbackError } = await fallbackQuery
          .order('created_at', { ascending: false }).limit(200);
        if (fallbackError) throw new Error('Comments unavailable');
        next = [...(fallback ?? [])].reverse().map(comment => {
          const author = normalizeJoinedProfile(comment.profiles);
          return {
            id: comment.id,
            post_id: comment.post_id,
            author_id: comment.profile_id,
            author_name: author?.name || author?.username || 'User',
            author_username: author?.username || author?.name || 'User',
            author_profile_pic: author?.profile_picture_index || 0,
            author_type: author?.type || 'STUDENT',
            content: comment.content,
            created_at: comment.created_at,
            isExpert: author?.type === 'EXPERT',
          };
        });
      } else {
        next = [...(data ?? [])].reverse().map(comment => ({
          ...comment,
          isExpert: comment.author_type === 'EXPERT',
        }));
      }
      if (!await verifiedViewer(owner)) return null;
      return filterBlockedContent(next, blockedIds, owner);
    } catch {
      return null;
    }
  };

  const addComment = async (postId: string, text: string): Promise<boolean> => {
    const owner = viewerId;
    if (commenting.current) return false;
    if (!owner || !postId || !userRegNo) {
      Alert.alert('Account required', 'Please sign in again before commenting.');
      return false;
    }
    if (!isValidCommunityText(text, 2000)) return false;
    commenting.current = true;
    try {
      if (!await verifiedViewer(owner)) throw new Error('Account changed');
      const { data, error } = await supabase.from('post_comment').insert([{
        post_id: postId,
        profile_id: owner,
        user_id: userRegNo,
        content: text.trim(),
        created_at: new Date().toISOString(),
      }]).select('id, profile_id, post_id').maybeSingle();
      if (error || !isConfirmedCommunityCommentInsert(data, owner, postId)) {
        throw new Error('Comment save not confirmed');
      }
      void recordAudit('community.comment', 'community_post', postId, {});
      return activeAccount.current === owner;
    } catch {
      if (activeAccount.current === owner) {
        Alert.alert('Comment not confirmed', 'Your draft is still available. Please try again.');
      }
      return false;
    } finally {
      commenting.current = false;
    }
  };

  /** Delete only the viewer's own comment, confirmed by the returned row. */
  const deleteOwnComment = async (commentId: string): Promise<boolean> => {
    const owner = viewerId;
    if (!owner || !commentId) return false;
    try {
      if (!await verifiedViewer(owner)) return false;
      const { data, error } = await supabase.from('post_comment')
        .delete().eq('id', commentId).eq('profile_id', owner)
        .select('id').maybeSingle();
      if (error || data?.id !== commentId) {
        Alert.alert('Deletion failed', 'You can only delete your own comments.');
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  return {
    posts: viewerId ? filterBlockedContent(posts, blockedIds, viewerId) : [],
    loadingPosts, postsError, refetchPosts,
    fetchNextPage, hasNextPage: Boolean(hasNextPage), isFetchingNextPage,
    deletePost,
    createPost,
    fetchComments,
    addComment,
    deleteOwnComment,
  };
};

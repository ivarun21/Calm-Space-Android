import { useRef } from 'react';
import { Alert } from 'react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommunityPost } from '@/types/Community';
import { useBlockedUsers } from '@/lib/useBlockedUsers';
import { filterBlockedContent } from '@/lib/userSafety';
import {
  isMatchingCommunityAccount, isOwnedCommunityPost, isConfirmedCommunityPostDelete,
  normalizeJoinedProfile,
} from '@/lib/communitySafety';

/** Community feed for the signed-in expert. Must not expose stale account data.
 * Database RLS remains responsible for reads and writes server-side. */
export const useCommunity = (_userRegNo: string | undefined) => {
  const { session } = useAuth();
  const viewerId = session?.user.id ?? null;
  const activeAccount = useRef(viewerId);
  activeAccount.current = viewerId;
  const deleting = useRef(new Set<string>());
  const queryClient = useQueryClient();
  const { blockedIds } = useBlockedUsers(viewerId);

  const verifiedViewer = async (expectedId: string) => {
    const { data, error } = await supabase.auth.getUser();
    return !error && isMatchingCommunityAccount(expectedId, data.user?.id) &&
      activeAccount.current === expectedId;
  };

  const { data: posts = [], isLoading: loadingPosts } = useQuery<CommunityPost[]>({
    queryKey: ['community_posts', viewerId],
    enabled: Boolean(viewerId),
    queryFn: async () => {
      if (!viewerId || !await verifiedViewer(viewerId)) {
        throw new Error('Community login required');
      }
      const { data, error } = await supabase
        .from('community_feed')
        .select('*')
        .order('created_at', { ascending: false });

      let nextPosts: CommunityPost[];
      if (error) {
        // Keep legacy database compatibility, but never return joined profile
        // internals or the unrestricted community_post row to screen components.
        const { data: legacy, error: legacyError } = await supabase
          .from('community_post')
          .select('id, profile_id, user_id, content, media_url, media_type, created_at, profiles(name, username, profile_picture_index, type)')
          .order('created_at', { ascending: false });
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

  return {
    posts: viewerId ? filterBlockedContent(posts, blockedIds, viewerId) : [],
    loadingPosts,
    deletePost,
  };
};

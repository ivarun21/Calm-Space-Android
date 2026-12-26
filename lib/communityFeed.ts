import { normalizeJoinedProfile } from '@/lib/communitySafety';
import type { CommunityPost, PostComment } from '@/types/Community';

// Community feed ki row-mapping teeno panel (Student/Expert/Admin)
// mein ek hi jagah (batch 6, 26 Dec 2026). Pehle yehi mapping teen
// jagah alag-alag likhi thi aur drift ho rahi thi. Queries/selects
// ab bhi har panel ke apne hain: Student/Peer select mein author
// naam aata hi nahi aur yahan bhi anonymous par naam khaali ho
// jata hai; Expert/Admin ko author dikhta hai. Create/delete/
// realtime/state har panel ka apna hi rakha hai, woh alag hai.

type FeedRow = Record<string, unknown> & Partial<CommunityPost>;
type CommentRow = Record<string, unknown> & Partial<PostComment>;

/** community_feed view ki row. Anonymous viewer ke liye author
 * naam/username state mein kabhi nahi aata, view de bhi de to. */
export function mapCommunityFeedRow(
  row: FeedRow,
  anonymous: boolean,
): CommunityPost {
  if (!anonymous) return row as CommunityPost;
  return { ...row, author_name: '', author_username: '' } as CommunityPost;
}

/** Purani community_post table ki row (feed view na ho tab ka
 * fallback), profiles join ke saath. */
export function mapLegacyCommunityPost(
  post: FeedRow & { profile_id?: unknown; user_id?: unknown; profiles?: unknown },
  anonymous: boolean,
): CommunityPost {
  const author = normalizeJoinedProfile(post.profiles);
  return {
    id: post.id as string,
    author_id: (post.profile_id || post.user_id) as string,
    author_name: anonymous ? '' : author?.name || author?.username || 'User',
    author_username: anonymous ? '' : author?.username || author?.name || 'User',
    author_profile_pic: author?.profile_picture_index || 0,
    author_type: author?.type || 'STUDENT',
    content: (post.content ?? null) as string | null,
    media_url: (post.media_url ?? null) as string | null,
    media_type: (post.media_type ?? null) as CommunityPost['media_type'],
    created_at: post.created_at as string,
  };
}

/** community_comments view ki row. */
export function mapCommunityCommentRow(
  row: CommentRow,
  anonymous: boolean,
): PostComment {
  return {
    ...row,
    ...(anonymous ? { author_name: '', author_username: '' } : null),
    isExpert: row.author_type === 'EXPERT',
  } as PostComment;
}

/** Purani post_comment table ki row (comments view na ho tab ka
 * fallback), profiles join ke saath. */
export function mapLegacyCommunityComment(
  comment: CommentRow & { profile_id?: unknown; user_id?: unknown; profiles?: unknown },
  anonymous: boolean,
): PostComment {
  const author = normalizeJoinedProfile(comment.profiles);
  return {
    id: comment.id as string,
    post_id: comment.post_id as string,
    author_id: (comment.profile_id || comment.user_id) as string,
    author_name: anonymous ? '' : author?.name || author?.username || 'User',
    author_username: anonymous ? '' : author?.username || author?.name || 'User',
    author_profile_pic: author?.profile_picture_index || 0,
    author_type: author?.type || 'STUDENT',
    content: comment.content as string,
    created_at: comment.created_at as string,
    isExpert: author?.type === 'EXPERT',
  };
}

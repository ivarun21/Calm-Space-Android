import { supabase } from './supabase';
import { logger } from './logger';

// Only remove files hosted in this app's own Supabase Storage bucket.
// Never derive a deletion path from an arbitrary external URL.
function ownedStoragePath(url: string, bucket: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const projectUrl = new URL(supabase.supabaseUrl);
  if (parsed.origin !== projectUrl.origin) return null;

  for (const access of ['public', 'sign']) {
    const prefix = `/storage/v1/object/${access}/${bucket}/`;
    if (parsed.pathname.startsWith(prefix)) {
      try {
        const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
        if (!path || path.split('/').some(part => !part || part === '.' || part === '..')) return null;
        return path;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Service to handle Supabase Storage operations
 */
export const storageService = {
  /**
   * Deletes user-owned files from storage
   * @param urls Array of public URLs to delete
   * @param bucket Bucket name
   */
  async deleteFilesByUrls(urls: (string | null)[], bucket: string = 'media') {
    const validUrls = urls.filter((url): url is string =>
      typeof url === 'string' && url.includes('/storage/v1/object/')
    );
    for (const url of validUrls) {
      const path = ownedStoragePath(url, bucket);
      if (!path) {
        // Do not claim account-data cleanup succeeded if an owned media URL
        // cannot be safely resolved. Leave the account for a retry.
        throw new Error('Unable to verify an owned storage object');
      }
      const { error } = await supabase.storage.from(bucket).remove([path]);
      if (error) {
        logger.warn('Failed to remove owned storage object');
        throw new Error('Account media cleanup failed');
      }
    }
  },

  /**
   * Comprehensive cleanup for a user before account deletion
   */
  async cleanupUserStorage(userId: string) {
    try {
      logger.info('Checking account-owned storage before deletion');

      // 1. Find community post media (Using profile_id/UUID)
      const { data: posts, error: postsError } = await supabase
        .from('community_post')
        .select('media_url')
        .eq('profile_id', userId);

      if (postsError) {
        throw new Error('Unable to verify community media for account deletion');
      } else if (posts && posts.length > 0) {
        const urls = posts.map(p => p.media_url);
        await this.deleteFilesByUrls(urls, 'media');
      }

      // 2. Fallback for legacy data (registration number)
      // This can be removed after data migration is fully confirmed
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('registration_number')
        .eq('id', userId)
        .maybeSingle();

      if (profileError) {
          throw new Error('Unable to verify account media ownership');
      } else if (profile?.registration_number) {
        const { data: legacyPosts, error: legacyPostsError } = await supabase
          .from('community_post')
          .select('media_url')
          .eq('user_id', profile.registration_number.toString());

        if (legacyPostsError) {
            throw new Error('Unable to verify legacy community media');
        } else if (legacyPosts && legacyPosts.length > 0) {
          const urls = legacyPosts.map(p => p.media_url);
          await this.deleteFilesByUrls(urls, 'media');
        }
      }

    } catch (error) {
      logger.warn('Account storage cleanup did not finish');
      throw error;
    }
  }
};

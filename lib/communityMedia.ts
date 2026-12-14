/**
 * Community media upload (Varun Kumar), shared by student and expert
 * community. Uploads land in the caller's own storage folder so storage
 * policies and account deletion can scope them.
 */
import * as FileSystem from 'expo-file-system';
import { supabase } from '@/lib/supabase';

export async function uploadCommunityMedia(
  uri: string,
  type: 'image' | 'video',
  ownerId: string,
  verifyOwner: (ownerId: string) => Promise<boolean>,
): Promise<string> {
  if (!uri.startsWith('file://') || !await verifyOwner(ownerId)) {
    throw new Error('Invalid media');
  }
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error('Media not found');
  const name = String(Date.now()) + '_' + Math.random().toString(36).substring(7) +
    (type === 'image' ? '.jpg' : '.mp4');
  const path = 'community/' + ownerId + '/' + name;
  const response = await fetch(uri);
  const data = await response.blob();
  if (!await verifyOwner(ownerId)) throw new Error('Account changed');
  const { error } = await supabase.storage.from('media').upload(path, data, {
    contentType: type === 'image' ? 'image/jpeg' : 'video/mp4',
    upsert: false,
  });
  if (error) throw new Error('Media upload failed');
  const { data: url } = supabase.storage.from('media').getPublicUrl(path);
  if (!url?.publicUrl) throw new Error('Media URL unavailable');
  return url.publicUrl;
}

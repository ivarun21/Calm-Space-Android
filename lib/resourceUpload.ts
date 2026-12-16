import { supabase } from './supabase';

// Expert resource upload: file goes to the existing library_pdfs
// bucket, the row goes to the existing library table, so students
// see it in Learning Support with no extra wiring.

export const RESOURCE_MAX_BYTES = 20 * 1024 * 1024;
export const RESOURCE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

export function validateResourceInput(input: {
  title: string;
  mimeType?: string | null;
  size?: number | null;
}): { ok: true; title: string } | { ok: false; error: string } {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) {
    return { ok: false, error: 'Give the resource a title (3 to 120 letters).' };
  }
  if (!input.mimeType || !RESOURCE_TYPES.includes(input.mimeType)) {
    return { ok: false, error: 'Only PDF, JPG or PNG files can be uploaded.' };
  }
  if (input.size != null && input.size > RESOURCE_MAX_BYTES) {
    return { ok: false, error: 'File is too large. Keep it under 20 MB.' };
  }
  return { ok: true, title };
}

export function resourceStoragePath(userId: string, fileName: string, now = Date.now()): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80) || 'resource.pdf';
  return `expert/${userId}/${now}-${safe}`;
}

export async function uploadLearningResource(input: {
  userId: string;
  title: string;
  description: string;
  category: string;
  uri: string;
  fileName: string;
  mimeType: string;
}): Promise<void> {
  const response = await fetch(input.uri);
  const data = await response.arrayBuffer();
  const path = resourceStoragePath(input.userId, input.fileName);
  const { error: uploadError } = await supabase.storage
    .from('library_pdfs')
    .upload(path, data, { contentType: input.mimeType, upsert: false });
  if (uploadError) throw new Error('upload-failed');
  const { error: insertError } = await supabase.from('library').insert({
    resource_title: input.title,
    description: input.description.trim() || 'No description available',
    category: input.category.trim() || 'REMEMBER BETTER',
    file_url: path,
    file_type: input.mimeType,
  });
  if (insertError) {
    await supabase.storage.from('library_pdfs').remove([path]);
    throw new Error('save-failed');
  }
}

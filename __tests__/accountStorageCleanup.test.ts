import { storageService } from '@/lib/storageService';
import { supabase } from '@/lib/supabase';

jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

jest.mock('@/lib/supabase', () => ({
  supabase: {
    supabaseUrl: 'https://example.supabase.co',
    storage: { from: jest.fn() },
    from: jest.fn(),
  },
}));

describe('account media cleanup safeguards', () => {
  afterEach(() => jest.clearAllMocks());

  it('removes only verified files from the configured project', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });

    await storageService.deleteFilesByUrls([
      'https://example.supabase.co/storage/v1/object/public/media/community/photo.jpg',
    ]);

    expect(remove).toHaveBeenCalledWith(['community/photo.jpg']);
  });

  it('fails closed for an untrusted storage URL', async () => {
    const remove = jest.fn();
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });

    await expect(storageService.deleteFilesByUrls([
      'https://other.supabase.co/storage/v1/object/public/media/private.jpg',
    ])).rejects.toThrow('Unable to verify');
    expect(remove).not.toHaveBeenCalled();
  });

  it('propagates failed Storage removal instead of allowing account deletion to continue', async () => {
    const remove = jest.fn().mockResolvedValue({ error: { message: 'Denied' } });
    (supabase.storage.from as jest.Mock).mockReturnValue({ remove });

    await expect(storageService.deleteFilesByUrls([
      'https://example.supabase.co/storage/v1/object/public/media/community/photo.jpg',
    ])).rejects.toThrow('Account media cleanup failed');
  });

  it('does not hide a failed account media lookup', async () => {
    (supabase.from as jest.Mock).mockReturnValue({
      select: () => ({ eq: async () => ({ data: null, error: { message: 'Denied' } }) }),
    });

    await expect(storageService.cleanupUserStorage('user-1')).rejects.toThrow(
      'Unable to verify community media'
    );
  });
});

import { supabase } from '@/lib/supabase';
import { resolveLoginEmail } from '@/lib/loginEmail';

jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: jest.fn(),
    from: jest.fn(),
  },
}));

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;

describe('resolveLoginEmail', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the email from the RPC when it exists', async () => {
    rpc.mockResolvedValue({ data: 'student@example.com', error: null });
    await expect(resolveLoginEmail('241302262')).resolves.toEqual({
      email: 'student@example.com',
      lookupFailed: false,
    });
  });

  it('reports not found when the RPC returns null', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(resolveLoginEmail('999')).resolves.toEqual({
      email: null,
      lookupFailed: false,
    });
  });

  it('reports lookupFailed when the RPC fails, without reading profiles as anon', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'function not found' },
    });
    await expect(resolveLoginEmail('241302262')).resolves.toEqual({
      email: null,
      lookupFailed: true,
    });
    // Anon profiles read log me permission denied deta tha.
    expect(from).not.toHaveBeenCalled();
  });
});

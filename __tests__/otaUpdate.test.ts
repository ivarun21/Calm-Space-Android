import { checkForOtaUpdateInBackground } from '@/lib/otaUpdate';

const mockCheck = jest.fn();
const mockFetch = jest.fn();
const mockToast = jest.fn();
const mockReload = jest.fn();

jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: () => mockCheck(),
  fetchUpdateAsync: () => mockFetch(),
  reloadAsync: () => mockReload(),
}));
jest.mock('react-native-toast-message', () => ({
  __esModule: true,
  default: { show: (options: unknown) => mockToast(options) },
}));

describe('on-air update background download', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockFetch.mockReset();
    mockToast.mockReset();
    mockReload.mockReset();
    mockReload.mockResolvedValue(undefined);
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
  });

  it('update mile to peeche download karke chhota message dikhata hai', async () => {
    mockCheck.mockResolvedValue({ isAvailable: true, manifest: { id: 'u1' } });
    mockFetch.mockResolvedValue({ isNew: true });
    await checkForOtaUpdateInBackground();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockToast).toHaveBeenCalledTimes(2);
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('update na mile to kuch download nahi hota', async () => {
    mockCheck.mockResolvedValue({ isAvailable: false });
    await checkForOtaUpdateInBackground();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
  });

  it('internet na ho to app rukti nahi, error bahar nahi aata', async () => {
    mockCheck.mockRejectedValue(new Error('network'));
    await expect(checkForOtaUpdateInBackground()).resolves.toBeUndefined();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });
});

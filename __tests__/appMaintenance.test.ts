import {
  isMaintenanceDue, MAINTENANCE_INTERVAL_MS,
} from '@/lib/appMaintenance';
import { FEED_MAX_PAGES, FEED_MAX_POSTS, trimFeed } from '@/lib/pagination';
import { CHAT_CACHE_MAX_CONVERSATIONS } from '@/lib/chatMessageCache';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  getAllKeys: jest.fn(async () => []),
  multiGet: jest.fn(async () => []),
  multiRemove: jest.fn(async () => undefined),
}));
jest.mock('expo-image', () => ({
  Image: { clearDiskCache: jest.fn(async () => true) },
}));

describe('app maintenance schedule', () => {
  const now = 1_800_000_000_000;

  it('runs when never run before', () => {
    expect(isMaintenanceDue(null, now)).toBe(true);
  });

  it('does not run again within a day', () => {
    expect(isMaintenanceDue(now - 60_000, now)).toBe(false);
    expect(isMaintenanceDue(now - MAINTENANCE_INTERVAL_MS + 1, now)).toBe(false);
  });

  it('runs again after a day', () => {
    expect(isMaintenanceDue(now - MAINTENANCE_INTERVAL_MS, now)).toBe(true);
  });
});

describe('feed memory limit', () => {
  it('caps posts and pages consistently', () => {
    expect(FEED_MAX_POSTS).toBe(200);
    expect(FEED_MAX_PAGES * 20).toBeGreaterThanOrEqual(FEED_MAX_POSTS);
  });

  it('trims to the newest posts only', () => {
    const items = Array.from({ length: 350 }, (_, i) => i);
    const trimmed = trimFeed(items);
    expect(trimmed).toHaveLength(200);
    expect(trimmed[0]).toBe(0);
    expect(trimFeed([1, 2])).toEqual([1, 2]);
  });
});

describe('chat cache total limit', () => {
  it('bounds total cached conversations per account', () => {
    expect(CHAT_CACHE_MAX_CONVERSATIONS).toBe(30);
  });
});

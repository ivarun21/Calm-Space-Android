import * as fs from 'fs';
import * as path from 'path';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => () => undefined),
    fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  },
}));

import { isOnlineState } from '../lib/networkStatus';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('no-internet sign', () => {
  it('internet band ho to offline', () => {
    expect(isOnlineState({ isConnected: false, isInternetReachable: false })).toBe(false);
    expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(false);
  });

  it('internet ho ya pata na ho to online (bina wajah banner nahi)', () => {
    expect(isOnlineState({ isConnected: true, isInternetReachable: true })).toBe(true);
    expect(isOnlineState({ isConnected: true, isInternetReachable: null })).toBe(true);
    expect(isOnlineState(null)).toBe(true);
  });

  it('banner poore app par hai aur wapas online par data taaza karta hai', () => {
    expect(read('app/_layout.tsx')).toContain('<OfflineBanner />');
    const banner = read('components/OfflineBanner.tsx');
    expect(banner).toContain('No internet connection');
    expect(banner).toContain('invalidateQueries');
  });

  it('offline mein dono chat screens message nahi atkate, draft rehta hai', () => {
    for (const rel of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
    ]) {
      const src = read(rel);
      expect(src).toContain('useOnline');
      expect(src).toContain('You are offline');
      expect(src).toContain('subscribeOnline');
    }
  });
});

describe('smooth animation', () => {
  it('screen turant khulti hai, ghost nahi banta', () => {
    // Slide transition me purani screen nayi ke peeche dikhti thi
    // (Varun, 23 Dec 2026), isliye screen bina animation khulti hai.
    const layout = read('app/_layout.tsx');
    expect(layout).toContain("animation: 'none'");
    expect(layout).not.toContain('slide_from_right');
    expect(layout).toContain('gestureEnabled: true');
  });

  it('teeno home panels ke tab bina ghost ke turant badalte hain', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      expect(read(rel)).toContain('<SmoothFadeIn');
      expect(read(rel)).not.toContain('key={activeTab}');
    }
  });

  it('chat popup ghost bina turant khulte hain', () => {
    // Fade se purani screen ghuli hui dikhti thi (Varun, 23 Dec 2026),
    // isliye popup bina fade ke turant khulta hai.
    expect(read('src/features/student/screens/ChatScreen.tsx'))
      .not.toContain('animationType="fade"');
  });
});

describe('internet message sirf upar wali bar (Varun, 22 Dec)', () => {
  it('slow internet (2G/3G) par slow, band par offline, warna online', () => {
    const { connectionQuality } = require('../lib/networkStatus');
    const base = { isConnected: true, isInternetReachable: true, type: 'cellular' };
    expect(connectionQuality({ ...base, details: { cellularGeneration: '2g' } })).toBe('slow');
    expect(connectionQuality({ ...base, details: { cellularGeneration: '3g' } })).toBe('slow');
    expect(connectionQuality({ ...base, details: { cellularGeneration: '4g' } })).toBe('online');
    expect(connectionQuality({ ...base, isConnected: false, details: null })).toBe('offline');
    expect(connectionQuality(null)).toBe('online');
  });

  it('bar chhoti hai, app peeche chalta hai, full-screen error nahi', () => {
    const banner = read('components/OfflineBanner.tsx');
    expect(banner).toContain('Slow internet connection');
    expect(banner).toContain("pointerEvents=\"none\"");
    expect(banner).toContain("position: 'absolute'");
    expect(banner).not.toContain('flex: 1');
  });
});

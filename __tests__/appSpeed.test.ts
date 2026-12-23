import * as fs from 'fs';
import * as path from 'path';

// Varun (22 Dec 2026): sab kuch milliseconds me, animation dikhe
// par rukawat na bane, messages hand-to-hand live.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('app speed', () => {
  it('inbox realtime pehla message turant, debounce ki der nahi', () => {
    const inbox = read('src/features/student/screens/MessagesScreen.tsx');
    expect(inbox).toContain('trailingReload');
    expect(inbox).not.toContain('clearTimeout(realtimeReloadTimerRef.current);\n      }\n      realtimeReloadTimerRef.current = setTimeout');
  });

  it('chat optimistic hai aur realtime duplicate rokta hai', () => {
    const chat = read('src/features/student/screens/ChatScreen.tsx');
    expect(chat).toContain("event: 'INSERT'");
    expect(chat).toContain('msg.id === newMessage.id');
    const expert = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(expert).toContain('item.id === incoming.id');
  });

  it('video chhote buffer se turant shuru hota hai', () => {
    expect(read('components/community/CommunityVideoPlayer.tsx'))
      .toContain('preferredForwardBufferDuration: 5');
  });

  it('login ke turant baad notification permission ek baar maangi jati hai', () => {
    const home = read('lib/useHomeNotifications.ts');
    expect(home).toContain("requestPermission('notifications')");
    expect(home).toContain('notification_permission_asked.');
    expect(home).not.toContain('setIsRationaleVisible(true)');
  });

  it('animation ek second se lambi nahi, breathing/background chhod kar', () => {
    for (const rel of [
      'components/AppIcon.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'components/chat/ChatLoadingSkeleton.tsx',
    ]) {
      const durations = [...read(rel).matchAll(/duration: (\d+)/g)]
        .map((match) => Number(match[1]));
      expect(Math.max(...durations)).toBeLessThanOrEqual(1000);
    }
  });

  it('khuli hui tab zinda rehti hai, wapas aane par dobara nahi banti', () => {
    for (const rel of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
    ]) {
      expect(read(rel)).toContain('KeepAliveTab');
      expect(read(rel)).toContain('usePrefetchRoutes');
    }
    const keepAlive = read('components/KeepAliveTab.tsx');
    expect(keepAlive).toContain("display: active ? 'flex' : 'none'");
    expect(read('lib/usePrefetchRoutes.ts')).toContain('runAfterInteractions');
  });
});

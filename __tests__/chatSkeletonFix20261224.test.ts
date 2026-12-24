import * as fs from 'fs';
import * as path from 'path';
import { inboxFooterText } from '../lib/chatLoadState';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('chat skeleton fix 2026-12-24', () => {
  it('load ke dauraan footer 0 active nahi dikhata', () => {
    expect(inboxFooterText({ conversationCount: 0, initialLoadDone: false }))
      .toBe('Loading conversations...');
    expect(inboxFooterText({ conversationCount: 0, initialLoadDone: true }))
      .toBe('0 active conversations');
    expect(inboxFooterText({ conversationCount: 2, initialLoadDone: false }))
      .toBe('2 active conversations');
    expect(inboxFooterText({
      conversationCount: 2, initialLoadDone: true, searchCount: 1,
    })).toBe('1 conversation found');
  });

  it.each([
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ])('%s cache persist + hydrate, opaque, parallel load', (rel) => {
    const src = read(rel);
    expect(src).toContain('loadScreenCache');
    expect(src).toContain('{ persist: true }');
    expect(src).toContain('Promise.all');
    expect(src).toContain('inboxFooterText');
    expect(src).not.toContain('removeClippedSubviews');
    expect(src).toContain("backgroundColor: '#F0E7FA'");
  });

  it('skeleton opaque hai, purani screen upar nahi dikhti', () => {
    expect(read('components/chat/ChatLoadingSkeleton.tsx'))
      .toContain("backgroundColor: '#F0E7FA'");
  });
});

describe('tab bar all panels', () => {
  it('Admin Messages: back nahi, sirf tab bar, Messages active', () => {
    expect(read('src/features/admin/screens/AdminMessagesScreen.tsx')).toContain('panel="admin"');
    const msg = read('src/features/student/screens/MessagesScreen.tsx');
    expect(msg).toContain("panel !== 'admin'");
    expect(msg).toContain('<PanelTabBar panel={panel} active="messages"');
  });
  it('Messages tab har panel me messages screen kholta hai', () => {
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).toContain("go('/student/message')");
    expect(bar).toContain("go('/expert/consultation')");
    expect(bar).toContain("go('/admin/message')");
    expect(read('src/features/expert/screens/ConsultationScreen.tsx'))
      .toContain('<PanelTabBar panel="expert" active="messages" />');
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .toContain("key: 'messages'");
  });
});

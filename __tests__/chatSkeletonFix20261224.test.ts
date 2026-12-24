import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('chat skeleton fix 2026-12-24', () => {
  it.each([
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ])('%s cache persist + hydrate, home jaisa gradient, parallel load', (rel) => {
    const src = read(rel);
    expect(src).toContain('loadScreenCache');
    expect(src).toContain('{ persist: true }');
    expect(src).toContain('Promise.all');
    expect(src).not.toContain('active conversation');
    expect(src).toContain('removeClippedSubviews={false}');
    expect(src).toContain('Colors.backgroundGradient');
    expect(src).not.toContain("backgroundColor: '#F0E7FA'");
  });

  it('skeleton ke peeche home jaisa gradient dikhta hai', () => {
    expect(read('components/chat/ChatLoadingSkeleton.tsx'))
      .toContain("backgroundColor: 'transparent'");
  });
});

describe('tab bar all panels', () => {
  it('Admin Messages: back nahi, sirf tab bar, Messages active', () => {
    expect(read('src/features/admin/screens/AdminMessagesScreen.tsx')).toContain('panel="admin"');
    const msg = read('src/features/student/screens/MessagesScreen.tsx');
    expect(msg).not.toContain('BackButton');
    expect(msg).toContain('<PanelTabBar panel={panel} active="messages"');
  });
  it('Messages tab sirf Admin me hai; Student/Expert home button se khulta hai', () => {
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).not.toContain("go('/student/message')");
    expect(bar).not.toContain("go('/expert/consultation')");
    expect(bar).toContain("go('/admin/message')");
    expect(read('src/features/expert/screens/ConsultationScreen.tsx'))
      .toContain('<PanelTabBar panel="expert" active="messages" />');
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .not.toContain("key: 'messages'");
  });
});

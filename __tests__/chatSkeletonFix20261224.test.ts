import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('chat loading fix 2026-12-26', () => {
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

  it('loading ke peeche home jaisa gradient dikhta hai', () => {
    expect(read('components/chat/ChatLoadingSkeleton.tsx'))
      .toContain("backgroundColor: 'transparent'");
  });
});

describe('tab bar all panels', () => {
  it('Admin Messages: back nahi, sirf tab bar, Messages active', () => {
    expect(read('src/features/admin/screens/AdminMessagesScreen.tsx')).toContain('panel="admin"');
    const msg = read('src/features/student/screens/MessagesScreen.tsx');
    expect(msg).not.toContain('BackButton');
    expect(msg).not.toContain('PanelTabBar');
    expect(read('lib/tabBarRoute.ts')).toContain("'/admin/message'");
  });
  it('Messages tab sirf Admin me hai; Student/Expert home button se khulta hai', () => {
    const bar = read('components/FixedTabBar.tsx');
    expect(bar).not.toContain("'/student/message'");
    expect(bar).not.toContain("'/expert/consultation'");
    expect(bar).toContain("goScreen('/admin/message'");
    expect(read('lib/tabBarRoute.ts')).toContain("'/expert/consultation'");
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .not.toContain("key: 'messages'");
  });
});

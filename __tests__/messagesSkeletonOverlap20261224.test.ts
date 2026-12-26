import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('messages skeleton overlap 2026-12-24', () => {
  it.each([
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ])('%s skeleton sirf bina cache, overlap nahi, back nahi tab bar hai', (rel) => {
    const src = read(rel);
    expect(src).not.toContain('BackButton');
    expect(src).toContain('PanelTabBar');
    expect(src).toContain('const inboxBodyState');
    expect(src).not.toContain('key={inboxBodyState}');
    expect(src).toContain("inboxBodyState === 'skeleton'");
    expect(src).toContain('removeClippedSubviews={false}');
  });

  it('student cache hote hi skeleton band', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).toContain('sentMessages.length > 0');
    expect(src).toContain("active=\"messages\"");
  });

  it('skeleton static hai, Animated/native driver nahi — ghost nahi banega', () => {
    const src = read('components/chat/ChatLoadingSkeleton.tsx');
    expect(src).not.toContain('Animated');
    expect(src).not.toContain('useNativeDriver');
  });

  it('expert cache hote hi skeleton band', () => {
    const src = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(src).toContain('groupedConversations.length > 0');
    expect(src).toContain('panel="expert" active="messages"');
  });
});

import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('messages overlapping permanent fix 2026-12-26', () => {
  it.each([
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ])('%s loading sirf bina cache, overlap nahi, back nahi tab bar hai', (rel) => {
    const src = read(rel);
    expect(src).not.toContain('BackButton');
    expect(src).not.toContain('PanelTabBar');
    expect(src).toContain('const inboxBodyState');
    expect(src).not.toContain('key={inboxBodyState}');
    expect(src).toContain("inboxBodyState === 'loading'");
    expect(src).not.toContain('ChatLoadingSkeleton');
    expect(src).toContain('removeClippedSubviews={false}');
  });

  it('student cache hote hi loading band', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).toContain('sentMessages.length > 0');
    expect(read('lib/tabBarRoute.ts')).toContain("active: 'messages'");
  });

  it('loading bilkul nahi — na spinner na text, seedha load', () => {
    const src = read('components/chat/ChatLoadingSkeleton.tsx');
    expect(src).not.toContain('ActivityIndicator');
    expect(src).not.toContain('Loading chats');
    expect(src).not.toContain('Loading messages');
    expect(src).not.toContain('Animated');
    expect(src).not.toContain('useNativeDriver');
    // Nakli chat rows wale style wapas nahi aane chahiye.
    expect(src).not.toContain('styles.row');
    expect(src).not.toContain('styles.bubble');
    expect(src).not.toContain('styles.line');
    expect(src).not.toContain('styles.avatar');
  });

  it.each([
    'src/features/student/screens/ChatScreen.tsx',
    'src/features/expert/screens/ExpertChatScreen.tsx',
  ])('%s chat page par bhi nakli rows nahi', (rel) => {
    const src = read(rel);
    expect(src).toContain('<ChatLoading />');
    expect(src).not.toContain('ChatLoadingSkeleton');
    expect(src).toContain("chatBodyState === 'loading'");
  });

  it('expert cache hote hi loading band', () => {
    const src = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(src).toContain('groupedConversations.length > 0');
    expect(read('lib/tabBarRoute.ts')).toContain("'/expert/consultation'");
  });
});

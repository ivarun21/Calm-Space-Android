import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('messages UI sync 2026-12-24', () => {
  it.each([
    'src/features/student/screens/MessagesScreen.tsx',
    'src/features/expert/screens/ConsultationScreen.tsx',
  ])('%s background home tab jaisa gradient, active-conversations bar nahi', (rel) => {
    const src = read(rel);
    expect(src).toContain('Colors.backgroundGradient');
    expect(src).not.toContain("backgroundColor: '#F0E7FA'");
    expect(src).not.toContain('active conversation');
    expect(src).not.toContain('inboxFooterText');
    // Ek bhi message na ho to ye dikhe.
    expect(src).toContain('No messages yet');
    expect(src).toContain('Start a chat with New Chat above');
  });

  it.each([
    'src/features/student/screens/ChatScreen.tsx',
    'src/features/expert/screens/ExpertChatScreen.tsx',
  ])('%s chat background bhi home jaisa gradient', (rel) => {
    expect(read(rel)).toContain('Colors.backgroundGradient');
  });
});

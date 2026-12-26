import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Varun, 26 Dec 2026: kisi ki bhi chat khule to header mein user ki
// profile photo, naam aur last seen ho; "Chat" word header mein nahi.
describe('chat header profile, name and last seen', () => {
  it('student, peer and admin shared chat shows avatar, name and last seen', () => {
    const src = read('src/features/student/screens/ChatScreen.tsx');
    expect(src).toContain('<ChatAvatar');
    expect(src).toContain('size={44}');
    expect(src).toContain(
      "visibleAlias || participantName || participantPublicName || 'User'",
    );
    // Presence ek hi shared rule se: aakhri message ka time
    // rakho, label usePresenceLabel banata hai.
    expect(src).toContain('setParticipantLastMessageAt(data.created_at)');
    expect(src).toContain('setParticipantLastMessageAt(newMessage.created_at)');
    expect(src).toContain('usePresenceLabel(participantLastMessageAt)');
    expect(src).not.toContain('Last message');
    expect(src).not.toContain("|| 'Chat'");
    // Admin wahi screen use karta hai, alag header nahi banta.
    expect(read('src/features/admin/screens/AdminChatScreen.tsx'))
      .toContain("from '@/src/features/student/screens/ChatScreen'");
  });

  it('expert chat title is the student name, not Chat', () => {
    const src = read('src/features/expert/screens/ExpertChatScreen.tsx');
    expect(src).toContain('<ChatAvatar');
    expect(src).toContain('size={44}');
    expect(src).toContain("visibleStudentProfile?.name || 'Student'");
    expect(src).toContain('studentPresence');
    expect(src).not.toContain('>Chat</Text>');
    expect(src).not.toContain('headerSubtitle');
  });

  it('presence label says Last seen', () => {
    const src = read('lib/chatDates.ts');
    expect(src).toContain('Last seen');
    expect(src).not.toContain('Last message');
  });
});

import * as fs from 'fs';

// Send par screen buffer (Varun, 29 Dec 2026): button "Sending..."
// hokar network tak band rehta tha aur ek samay par ek hi message
// ja sakta tha, isliye har panel mein send atka hua lagta tha.
describe('message send buffer nahi', () => {
  const chats = [
    'src/features/student/screens/ChatScreen.tsx',
    'src/features/expert/screens/ExpertChatScreen.tsx',
  ];
  it('sab panel: Sending wala buffer aur ek-message lock nahi', () => {
    for (const file of chats) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toContain('Sending...');
      expect(text).not.toContain('isSending');
      expect(text).not.toContain('sendRequestInFlight');
      expect(text).not.toContain('sendInFlightRef');
      // Optimistic message pehle screen par, server peeche.
      expect(text).toContain("send_state: 'sending'");
    }
  });
  it('cache phone par peeche likhta hai, send frame mein nahi', () => {
    const text = fs.readFileSync('lib/chatMessageCache.ts', 'utf8');
    expect(text).toContain('schedulePersist');
    expect(text).toContain('cancelPersist(accountId)');
  });
});

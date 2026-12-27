/**
 * Band-app message notification mein bhejne wale ka naam
 * (27 Dec 2026): naam server par sender profile se, message ka
 * content kabhi nahi.
 */
import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('message push sender name', () => {
  const server = read('supabase/functions/send-push/index.ts');
  const messageBranch = server.slice(server.indexOf("notification.type !== 'message'"));

  it('naam sender ki profile se aata hai, client title par bharosa nahi', () => {
    expect(messageBranch).toContain(".select('name').eq('id', auth.user.id)");
    expect(messageBranch).toContain("title: senderName || 'New message'");
    expect(messageBranch).toContain("body: 'Sent you a message'");
  });

  it('message content select ya notification mein kabhi nahi', () => {
    expect(messageBranch).toContain(
      ".select('sender_id, receiver_id, created_at')",
    );
    expect(messageBranch).not.toContain('message.content');
    expect(messageBranch).not.toContain('message.text');
    expect(messageBranch).not.toContain("body: 'You have a new message'");
  });
});

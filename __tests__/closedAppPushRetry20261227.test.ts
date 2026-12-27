import * as fs from 'fs';
import * as path from 'path';
const read=(r:string)=>fs.readFileSync(path.join(process.cwd(),r),'utf8');
describe('band-app push dobara koshish',()=>{
 it('server dedupe sirf accept par kharch hota hai',()=>{
  const s=read('supabase/functions/send-push/index.ts');
  expect(s).toContain('firstPushForMessage.has(notification.messageId as string)');
  expect(s).toContain('firstPushForMessage.mark(notification.messageId as string)');
  expect(s).not.toContain('if (!firstPushForMessage(notification.messageId');
 });
 it('client do koshish karta hai',()=>{
  const s=read('lib/notificationService.ts');
  expect(s).toContain('for (let attempt = 0; attempt < 2; attempt += 1)');
 });
 it('chat screen badle tab bhi push jaata hai',()=>{
  const s=read('src/features/student/screens/ChatScreen.tsx');
  expect(s.indexOf('void notifyNewMessage(contact, owner, sentMessageId)'))
    .toBeLessThan(s.indexOf('if (activeChatKeyRef.current !== key) return;'));
 });
});

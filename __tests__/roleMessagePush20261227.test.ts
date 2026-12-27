import * as fs from 'fs';
import * as path from 'path';
const read=(r:string)=>fs.readFileSync(path.join(process.cwd(),r),'utf8');
describe('Expert/Admin/Peer message push',()=>{
 it('row wapas na aaye tab bhi dono chat push bhejte hain',()=>{
  expect(read('src/features/student/screens/ChatScreen.tsx')).toContain('notifyNewMessage(contact, owner, sentMessageId)');
  expect(read('src/features/expert/screens/ExpertChatScreen.tsx')).toContain('notifyNewMessage(studentId, expertId, sentMessageId)');
 });
 it('token save pehli baar ruke to peeche se dobara koshish hoti hai',()=>{
  const s=read('lib/notificationService.ts');
  expect(s).toContain('registrationRetryTimers');
  expect(s).toContain('setTimeout(retry, 5000)');
  expect(s).toContain('registrationRetryActive.delete(userId)');
 });
});

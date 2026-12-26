import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 26 Dec 2026: Expert Consultations header mein bhi wahi
// size ki dikkat thi jo Student Messages mein thi — New Chat
// button aur subtitle title ko daba kar chhota kar rahe the.
describe('Expert Consultations header 2026-12-26', () => {
  it('header mein icon ke saath sirf Consultations hai, subtitle/sideWidth nahi', () => {
    const src = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(src).toContain('title="Consultations"');
    expect(src).toContain('icon="chatbubbles-outline"');
    expect(src).not.toContain('Private chats');
    expect(src).not.toContain('sideWidth={112}');
  });

  it('New Chat button search box ke neeche hai, header mein nahi', () => {
    const src = read('src/features/expert/screens/ConsultationScreen.tsx');
    const searchAt = src.indexOf('Search your chats...');
    const newChatAt = src.indexOf('accessibilityLabel="Start a new chat"');
    expect(searchAt).toBeGreaterThan(-1);
    expect(newChatAt).toBeGreaterThan(searchAt);
    expect(src).not.toContain('New Chat above');
  });
});

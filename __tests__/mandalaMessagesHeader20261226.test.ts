import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Mandala line + Student Messages header 2026-12-26', () => {
  it('Mandala wali line do row mein bade size par hai, shrink nahi hoti', () => {
    const src = read('src/features/toolkit/screens/mandala-editor.tsx');
    expect(src).toContain("Pick a design, choose a colour,\\ntap a part to fill it.");
    expect(src).toContain('numberOfLines={2}');
    expect(src).not.toContain('Pick a design, choose a colour, tap a part to fill it.</Text>');
    expect(src).toMatch(/subtitle: \{[^}]*fontSize: 15/);
  });

  it('Student Messages header mein icon ke saath sirf Messages hai', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).toContain('title="Messages"');
    expect(src).toContain('icon="chatbubbles-outline"');
    expect(src).not.toContain('My Conversations');
    expect(src).not.toContain('Private chats');
  });

  it('New Chat button search box ke neeche hai, header mein nahi', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    const searchAt = src.indexOf('Search your chats...');
    const newChatAt = src.indexOf('accessibilityLabel="Start a new chat"');
    expect(searchAt).toBeGreaterThan(-1);
    expect(newChatAt).toBeGreaterThan(searchAt);
    expect(src).not.toContain('New Chat above');
  });
});

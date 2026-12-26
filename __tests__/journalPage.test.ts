import * as fs from 'fs';
import * as path from 'path';

// My Journal seedha likhne wala page (Varun, 20 Dec 2026): tabs nahi,
// Doodles nahi, neeche plus sirf Gratitude ke liye.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('my journal page', () => {
  const journal = read('src/features/student/screens/JournalScreen.tsx');

  it('upar ke tabs aur doodles nahi hain', () => {
    expect(journal).not.toContain('All Entries');
    expect(journal.toLowerCase()).not.toContain('doodle');
  });

  it('likhne wala box aur purani entries ek hi page par hain', () => {
    expect(journal).toContain('accessibilityLabel="Journal entry text"');
    expect(journal).toContain('RECENT');
    expect(journal).toContain('Saved Gratitude Entries');
  });

  it('neeche plus sirf gratitude kholta hai', () => {
    expect(journal).toContain('accessibilityLabel="Add gratitude"');
    expect(journal).toContain('onPress={() => openGratitudeModal()}');
    // "Write today's entry" plus nahi hai: purani date khuli ho tab
    // aaj ki entry par wapas jaane ka link hai
    expect(journal).toContain('selectedDate !== getLocalDateKey()');
    expect(journal).toContain('onPress={openToday}');
  });

  it('entry autosave hoti hai, Save Entry button nahi hai', () => {
    expect(journal).toContain('accessibilityLabel="Entry autosaved"');
    expect(journal).toContain('>Autosaved</Text>');
  });

  it('lock ki jagah Share button hai, entry phone share se jaati hai', () => {
    expect(journal).not.toContain('lock-closed-outline');
    expect(journal).toContain('accessibilityLabel="Share journal entry"');
    expect(journal).toContain('Share.share({');
  });

  it('toolkit mein Breathing aur Free Doodling nahi hain', () => {
    const toolkit = read('components/student/ToolkitModal.tsx');
    expect(toolkit).not.toContain("name: 'Breathing'");
    expect(toolkit).not.toContain('Free Doodling');
  });
});

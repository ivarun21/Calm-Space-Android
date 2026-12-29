import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('journal gratitude pill + panel sync', () => {
  const screen = read('src/features/student/screens/JournalScreen.tsx');

  it('plus button is a Gratitude pill with heart logo and name', () => {
    expect(screen).toContain('accessibilityLabel="Add gratitude"');
    expect(screen).toContain('<Ionicons name="heart" size={20} color="#E8A33D" />');
    expect(screen).toContain('>Gratitude</Text>');
    expect(screen).toContain("flexDirection: 'row'");
  });

  it('student and expert panels share the same journal screen', () => {
    expect(read('app/student/(wellbeing)/journal.tsx')).toContain('JournalScreen');
    expect(read('app/expert/(wellbeing)/journal.tsx')).toContain('JournalScreen');
  });

  it('returning to the screen merges the server copy for the same account', () => {
    expect(screen).toContain('useFocusEffect');
    expect(screen).toContain('fetchRemoteJournal(userId)');
    expect(screen).toContain('mergeJournalEntries(journalEntriesRef.current, remote.journal)');
    expect(screen).toContain('mergeGratitudeEntries(gratitudeEntriesRef.current, remote.gratitude)');
  });
});

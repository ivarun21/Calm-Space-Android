import * as fs from 'fs';
import * as path from 'path';

const screen = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/JournalScreen.tsx'),
  'utf8',
);

describe('journal recent select mode', () => {
  it('long press starts selecting like messages', () => {
    expect(screen).toContain('onLongPress={() => startSelecting(entry.date)}');
    expect(screen).toContain('Select All');
    expect(screen).toContain('Delete All');
    expect(screen).toContain('Tap more notes to select them, then Delete');
  });

  it('delete confirms and clears local plus server rows', () => {
    expect(screen).toContain('Deleted notes cannot be recovered.');
    expect(screen).toContain("syncJournalDay(deleteUser, date, '')");
    expect(screen).toContain('journalEntriesKey(deleteUser)');
  });
});

describe('journal clear today', () => {
  it('clear all only for today with confirm', () => {
    expect(screen).toContain("Clear today's entry?");
    expect(screen).toContain('selectedDate === getLocalDateKey() && journalText.trim().length > 0');
    expect(screen).toContain('Other days will stay.');
  });
});

// Journal calendar: a day with an entry shows a green circle.
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..');
const screen = fs.readFileSync(
  path.join(root, 'src/features/student/screens/JournalScreen.tsx'),
  'utf8',
);

describe('journal entry green circle', () => {
  it('marks entry days from the saved entries', () => {
    expect(screen).toContain('entryDates');
    expect(screen).toContain('journalEntries.filter((e) => e.text?.trim())');
    expect(screen).toContain('const hasEntry = entryDates.has(key)');
  });

  it('draws the green circle and keeps the selected day readable', () => {
    expect(screen).toContain("hasEntry ? '#DDF0E2'");
    expect(screen).toContain("borderColor: '#2E7D52'");
    expect(screen).toContain("selected ? '#171233'");
    expect(screen).toContain("hasEntry ? ', has entry' : ''");
  });
});

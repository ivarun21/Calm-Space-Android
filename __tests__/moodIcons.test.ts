import * as fs from 'fs';
import * as path from 'path';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

describe('mood icons, no emoji, no note box', () => {
  it('check-in grid draws vector icons for all eight moods', () => {
    const grid = read('components/student/MoodGrid.tsx');
    expect(grid).toContain('MoodIcon');
    expect(grid).not.toContain('>{mood.emoji}<');
    const icon = read('components/student/MoodIcon.tsx');
    for (const kind of ['happy', 'good', 'neutral', 'sad', 'angry', 'anxious', 'stressed', 'tired']) {
      expect(icon).toContain(kind);
    }
  });

  it('check-in modal has no note box and no emoji title', () => {
    const modal = read('components/student/MoodCheckInModal.tsx');
    expect(modal).not.toContain('Add a note first');
    expect(modal).not.toContain('TextInput');
    expect(modal).toContain('Mood Check-In');
  });

  it('home faces use the same mood icons', () => {
    const home = read('src/features/student/screens/StudentHomeScreen.tsx');
    expect(home).toContain('MoodIcon');
    expect(home).not.toContain('MoodFace');
  });
});

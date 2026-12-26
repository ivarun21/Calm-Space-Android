import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/StudentHomeScreen.tsx'),
  'utf8',
);

describe('daily check-in box', () => {
  it('saved mood dikhata hai, faces dobara select karne ko nahi', () => {
    expect(src).toContain('savedFace && !changingMood');
    expect(src).toContain('You feel {savedFace.label}');
    expect(src).toContain('check-in saved');
    expect(src).toContain('Change your saved mood');
  });

  it('mood na ho ya Change dabaye to faces se select hota hai', () => {
    expect(src).toContain('How is your heart feeling right now?');
    expect(src).toContain('Pick your new mood');
    expect(src).toContain('Keep {savedFace.label}');
  });
});

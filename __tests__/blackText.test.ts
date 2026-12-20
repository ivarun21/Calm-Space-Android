import * as fs from 'fs';
import * as path from 'path';

// Saara text black/dark (Varun, 20 Dec 2026): halka muted text nahi,
// background theme waise hi.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('black/dark text', () => {
  it('theme mein text black define hai', () => {
    const colors = read('src/theme/colors.ts');
    expect(colors).toContain("text: '#171233'");
    expect(colors).toContain("black: '#171233'");
    expect(colors).toContain("textLight: '#4B4560'");
  });

  it('3-Minute Gratitude ka text halka nahi hai', () => {
    const screen = read('src/features/toolkit/screens/three-minute-gratitude.tsx');
    expect(screen).toContain('placeholderTextColor="#4B4560"');
    expect(screen).not.toContain("color: '#5B4BC4'");
  });
});

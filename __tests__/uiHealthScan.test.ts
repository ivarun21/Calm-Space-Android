import * as fs from 'fs';
import * as path from 'path';

// 21 Dec UI/UX + app health deep scan ki raksha: emoji/glyph ki jagah
// icon, mood calendar par apna yellow icon, user ko technical shabd
// nahi, halka placeholder nahi, chhote button nahi, list purane
// phone par halki.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('ui health scan 2026-12-21', () => {
  it('doodle undo/redo emoji nahi, icon hai', () => {
    const doodle = read('src/features/student/screens/DoodleScreen.tsx');
    expect(doodle).toContain('arrow-undo-outline');
    expect(doodle).toContain('arrow-redo-outline');
    expect(doodle).not.toContain('↩');
    expect(doodle).not.toContain('↪');
  });

  it('mood calendar par chhota emoji nahi, apna MoodIcon hai', () => {
    const cal = read('components/student/MoodCalendar.tsx');
    expect(cal).toContain('moodKindForEmoji');
    expect(cal).not.toContain('fontSize: 9');
    expect(read('components/student/MoodIcon.tsx')).toContain('moodLabelForEmoji');
  });

  it('emergency screen par technical naam nahi', () => {
    expect(read('src/features/student/screens/StudentEmergencyScreen.tsx')).not.toContain('Supabase');
    expect(read('src/features/expert/screens/ExpertEmergencyScreen.tsx')).not.toContain('Supabase');
  });

  it('auth/help placeholder halka nahi', () => {
    for (const rel of [
      'src/features/auth/screens/LoginScreen.tsx',
      'src/features/auth/screens/StudentRegisterScreen.tsx',
      'src/features/auth/screens/ForgotPasswordScreen.tsx',
      'src/features/public/screens/HelpScreen.tsx',
    ]) {
      expect(read(rel)).not.toContain('placeholderTextColor="#8A84A3"');
    }
  });

  it('mandala rang ka code user ko nahi dikhta', () => {
    const mandala = read('src/features/toolkit/screens/mandala-editor.tsx');
    expect(mandala).not.toContain('{selectedColor}</Text>');
    expect(mandala).toContain('>Selected</Text>');
  });

  it('community list purane phone par halki hai', () => {
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx')).toContain('initialNumToRender={6}');
    expect(read('components/expert/ExpertCommunityTab.tsx')).toContain('initialNumToRender={6}');
  });
});

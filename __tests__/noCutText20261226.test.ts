import * as fs from 'fs';
import * as path from 'path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

// Varun, 26 Dec 2026: heading/label/button wrap nahi honge,
// ek hi line mein size adjust karke fit honge, katega bhi nahi.
// Lambe paragraph wrap rahenge, warna woh kat jayenge.
describe('heading ek line, kata hua text kahin nahi', () => {
  it('Mood History Calendar title ek line mein hai, month button neeche', () => {
    const src = read('components/student/MoodCalendar.tsx');
    expect(src).toContain('numberOfLines={1} adjustsFontSizeToFit');
    expect(src).toContain('>Mood History Calendar</Text>');
    expect(src).toContain("justifyContent: 'flex-end'");
  });

  it('Messages header subtitle ek line mein size fit hota hai', () => {
    const src = read('src/features/student/screens/MessagesScreen.tsx');
    expect(src).toContain('styles.headerSubtitle');
    expect(src).toContain('numberOfLines={1} adjustsFontSizeToFit');
  });

  it('CALM Support ke card aur button text wrap hokar poore size mein dikhte hain', () => {
    const src = read('src/features/student/screens/StudentCalmScreen.tsx');
    // Varun, 26 Dec 2026: text wrap rahe, button chhota bas click/read layak.
    expect(src).toContain('<Text style={styles.cardTitle}>Professional Support</Text>');
    expect(src).toContain('<Text style={styles.cardSubtitle}>Connect with health professionals, anytime</Text>');
    expect(src).toContain('<Text style={styles.supportLabel}>{label}</Text>');
    expect(src).toContain('minHeight: 96');
    expect(src).toContain("supportLabel: { color: '#171233', fontSize: 14");
    // Sirf header title ek line mein rehta hai.
    expect(src.match(/adjustsFontSizeToFit/g)).toHaveLength(1);
  });

  it('quote aur journal title slice se nahi kat-te', () => {
    expect(read('lib/chatReply.ts')).not.toContain('…');
    expect(read('src/features/student/screens/JournalScreen.tsx')).not.toContain('slice(0, 42)');
  });

  it('jo Text ek line mein fit hota hai uska minimum size pakka hai', () => {
    const files = [
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/admin/screens/AdminHomeScreen.tsx',
      'components/student/MoodCalendar.tsx',
      'components/student/MoodInsightsCard.tsx',
    ];
    for (const file of files) {
      for (const line of read(file).split('\n')) {
        if (line.includes('adjustsFontSizeToFit')) {
          expect(line).toContain('minimumFontScale');
          expect(line).toContain('numberOfLines={1}');
        }
      }
    }
  });
});

import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('profile overlap all panels', () => {
  it('Student Settings/Profile badle to andar ka content naya banta hai', () => {
    const screen = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(screen).toContain('<View key={view} style={styles.settingContainer}>');
    expect(screen).toContain('<ScrollView key={view} removeClippedSubviews={false}');
  });

  it('Expert aur Admin Settings me clipped ghost nahi rehta', () => {
    expect(read('src/features/expert/screens/ExpertSettingsScreen.tsx'))
      .toContain('<ScrollView removeClippedSubviews={false}');
    expect(read('src/features/admin/screens/AdminSettingsScreen.tsx'))
      .toContain('<ScrollView removeClippedSubviews={false}');
  });
});

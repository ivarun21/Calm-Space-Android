const fs = require('fs');
const path = require('path');
const {
  SUPPRESSED_OPTION_WARNINGS,
  suppressAgpOptionWarnings,
} = require('../plugins/withGradleVersion');

// Screenshot warnings (24 Dec 2026): AGP 9 prints a yellow
// "option setting 'android.builtInKotlin=false' is deprecated" and
// the same for android.newDsl on every build. Both opt-outs come
// from the Expo SDK 58 template and are still required, so the
// plugin merges AGP's official suppress list into the generated
// gradle.properties instead of removing the opt-outs.
describe('AGP option warning suppress (gradle.properties)', () => {
  const templateProperties =
    'org.gradle.jvmargs=-Xmx2048m\n' +
    'android.builtInKotlin=false\n' +
    'android.newDsl=false\n';

  it('adds the suppress line for both opt-outs', () => {
    const result = suppressAgpOptionWarnings(templateProperties);
    expect(result).toContain(
      'android.suppressUnsupportedOptionWarnings=android.builtInKotlin,android.newDsl'
    );
    // Opt-outs stay: removing them breaks the build until Expo/RN
    // move to built-in Kotlin + new DSL.
    expect(result).toContain('android.builtInKotlin=false');
    expect(result).toContain('android.newDsl=false');
  });

  it('merges with an existing suppress list without duplicates', () => {
    const existing =
      templateProperties +
      'android.suppressUnsupportedOptionWarnings=android.prefabVersion,android.builtInKotlin\n';
    const result = suppressAgpOptionWarnings(existing);
    expect(result).toContain(
      'android.suppressUnsupportedOptionWarnings=android.prefabVersion,android.builtInKotlin,android.newDsl'
    );
    expect(result.match(/android\.suppressUnsupportedOptionWarnings=/g)).toHaveLength(1);
  });

  it('is idempotent across repeated prebuilds', () => {
    const once = suppressAgpOptionWarnings(templateProperties);
    expect(suppressAgpOptionWarnings(once)).toBe(once);
  });

  it('only suppresses the two known opt-out warnings', () => {
    expect(SUPPRESSED_OPTION_WARNINGS).toEqual(['android.builtInKotlin', 'android.newDsl']);
  });

  it('plugin stays registered in app.json', () => {
    const appJson = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
    expect(appJson).toContain('"./plugins/withGradleVersion"');
  });
});

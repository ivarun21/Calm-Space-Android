const fs = require('fs');
const path = require('path');
const { GRADLE_VERSION, pinGradleVersion } = require('../plugins/withGradleVersion');

describe('withGradleVersion plugin', () => {
  it('pins the wrapper to the Expo SDK Gradle version', () => {
    const upgraded =
      'distributionBase=GRADLE_USER_HOME\n' +
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.3-bin.zip\n' +
      'zipStoreBase=GRADLE_USER_HOME\n';
    const pinned = pinGradleVersion(upgraded);
    expect(pinned).toContain(`gradle-${GRADLE_VERSION}-bin.zip`);
    expect(pinned).not.toContain('9.9.3');
    expect(pinned).toContain('distributionBase=GRADLE_USER_HOME');
    expect(pinned).toContain('zipStoreBase=GRADLE_USER_HOME');
  });

  it('is idempotent across repeated prebuilds', () => {
    const once = pinGradleVersion('distributionUrl=https\\://example.com/gradle-9.9.3-bin.zip\n');
    expect(pinGradleVersion(once)).toBe(once);
  });

  it('adds the line when it is missing', () => {
    const pinned = pinGradleVersion('distributionBase=GRADLE_USER_HOME\n');
    expect(pinned).toContain(`distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`);
  });

  it('is registered in app.json', () => {
    const appJson = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
    expect(appJson).toContain('"./plugins/withGradleVersion"');
  });
});

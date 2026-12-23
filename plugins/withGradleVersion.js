/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Android Studio's Gradle upgrade prompt bumped the wrapper to a Gradle
 * version the bundled Kotlin cannot compile with, which broke sync and
 * builds. The android/ folder is generated on every prebuild, so the
 * fix has to live here: pin the wrapper back to the Gradle version
 * Expo SDK 55 ships with, on every prebuild.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const GRADLE_VERSION = '9.0.0';
const DISTRIBUTION_URL = `https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`;

function pinGradleVersion(properties) {
  if (/^distributionUrl=.*$/m.test(properties)) {
    return properties.replace(/^distributionUrl=.*$/m, `distributionUrl=${DISTRIBUTION_URL}`);
  }
  return `${properties.trimEnd()}\ndistributionUrl=${DISTRIBUTION_URL}\n`;
}

function withGradleVersion(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const propertiesPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'gradle',
        'wrapper',
        'gradle-wrapper.properties'
      );
      const existing = await fs.promises.readFile(propertiesPath, 'utf8');
      await fs.promises.writeFile(propertiesPath, pinGradleVersion(existing));
      return modConfig;
    },
  ]);
}

module.exports = withGradleVersion;
module.exports.GRADLE_VERSION = GRADLE_VERSION;
module.exports.pinGradleVersion = pinGradleVersion;

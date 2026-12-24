/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Android Studio's Gradle upgrade prompt bumped the wrapper to a Gradle
 * version the bundled Kotlin cannot compile with, which broke sync and
 * builds. The android/ folder is generated on every prebuild, so the
 * fix has to live here: pin the wrapper back to the Gradle version
 * Expo SDK 58 ships with, on every prebuild.
 *
 * The SDK 58 template also writes android.builtInKotlin=false and
 * android.newDsl=false into gradle.properties. Those AGP 9 opt-outs
 * are still needed (expo-constants and the kotlin-android plugin use
 * the legacy variant API, which the new DSL removes), but AGP prints
 * a yellow "option setting is deprecated" warning for each of them on
 * every build. AGP's own suppress list silences exactly those two
 * known warnings without hiding anything else, so it is merged into
 * gradle.properties here too. Drop the opt-outs and this suppress
 * line together when Expo/RN move to built-in Kotlin + new DSL.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const GRADLE_VERSION = '9.4.1';
const DISTRIBUTION_URL = `https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`;

function pinGradleVersion(properties) {
  if (/^distributionUrl=.*$/m.test(properties)) {
    return properties.replace(/^distributionUrl=.*$/m, `distributionUrl=${DISTRIBUTION_URL}`);
  }
  return `${properties.trimEnd()}\ndistributionUrl=${DISTRIBUTION_URL}\n`;
}

const SUPPRESSED_OPTION_WARNINGS = ['android.builtInKotlin', 'android.newDsl'];

function suppressAgpOptionWarnings(properties) {
  const line = /^android\.suppressUnsupportedOptionWarnings=(.*)$/m;
  const match = properties.match(line);
  if (!match) {
    return `${properties.trimEnd()}\nandroid.suppressUnsupportedOptionWarnings=${SUPPRESSED_OPTION_WARNINGS.join(',')}\n`;
  }
  const existing = match[1].split(',').map((entry) => entry.trim()).filter(Boolean);
  const merged = [...existing];
  for (const option of SUPPRESSED_OPTION_WARNINGS) {
    if (!merged.includes(option)) merged.push(option);
  }
  return properties.replace(line, `android.suppressUnsupportedOptionWarnings=${merged.join(',')}`);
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

      const gradlePropertiesPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'gradle.properties'
      );
      const gradleProperties = await fs.promises.readFile(gradlePropertiesPath, 'utf8');
      await fs.promises.writeFile(
        gradlePropertiesPath,
        suppressAgpOptionWarnings(gradleProperties)
      );
      return modConfig;
    },
  ]);
}

module.exports = withGradleVersion;
module.exports.GRADLE_VERSION = GRADLE_VERSION;
module.exports.pinGradleVersion = pinGradleVersion;
module.exports.SUPPRESSED_OPTION_WARNINGS = SUPPRESSED_OPTION_WARNINGS;
module.exports.suppressAgpOptionWarnings = suppressAgpOptionWarnings;

/**
 * Firebase google-services pakka lagao (Varun, 26 Dec 2026).
 * android/ folder purana ho to bina --clean prebuild par
 * googleServicesFile kabhi-kabhi andar nahi jaata, phir phone par
 * FCM token banta hi nahi aur band-app notification nahi aata.
 * Ye plugin har prebuild par file copy + gradle plugin dono
 * pakke karta hai, chahe android folder purana hi kyun na ho.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

function patchRootBuildGradle(contents) {
  if (contents.includes('com.google.gms:google-services')) return contents;
  return contents.replace(
    /dependencies\s*\{/,
    "dependencies {\n        classpath('com.google.gms:google-services:4.4.2')",
  );
}

function patchAppBuildGradle(contents) {
  if (contents.includes('com.google.gms.google-services')) return contents;
  return `${contents}\napply plugin: 'com.google.gms.google-services'\n`;
}

function withGoogleServices(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot;
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      const source = path.join(projectRoot, 'google-services.json');
      if (fs.existsSync(source)) {
        fs.mkdirSync(path.join(androidRoot, 'app'), { recursive: true });
        fs.copyFileSync(source, path.join(androidRoot, 'app', 'google-services.json'));
      }
      const rootGradle = path.join(androidRoot, 'build.gradle');
      if (fs.existsSync(rootGradle)) {
        fs.writeFileSync(rootGradle, patchRootBuildGradle(fs.readFileSync(rootGradle, 'utf8')));
      }
      const appGradle = path.join(androidRoot, 'app', 'build.gradle');
      if (fs.existsSync(appGradle)) {
        fs.writeFileSync(appGradle, patchAppBuildGradle(fs.readFileSync(appGradle, 'utf8')));
      }
      return modConfig;
    },
  ]);
}

module.exports = withGoogleServices;
module.exports.patchRootBuildGradle = patchRootBuildGradle;
module.exports.patchAppBuildGradle = patchAppBuildGradle;

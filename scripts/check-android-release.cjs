'use strict';

// Local Android Studio/Gradle release checks. No EAS account, EAS CLI or
// cloud-build configuration is required for this workflow.
const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_ANDROID_PACKAGE = 'com.calmspace.helpdeskapp';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function verifyAndroidRelease({ app, pkg }) {
  const errors = [];
  const warnings = [];
  const expo = app?.expo;

  if (!expo || expo.android?.package !== EXPECTED_ANDROID_PACKAGE) {
    errors.push('Android applicationId differs from the existing Play package: ' + EXPECTED_ANDROID_PACKAGE);
  }
  if (expo?.updates?.enabled !== false) {
    errors.push('Remote Expo Updates must be disabled for this Android Studio-only workflow.');
  }
  if (!pkg?.dependencies?.expo || !pkg?.dependencies?.['expo-router']) {
    errors.push('Expo SDK and Expo Router are required to build the current app; do not remove them.');
  }
  if (typeof expo?.extra?.expoPushProjectId !== 'string' ||
      !UUID.test(expo.extra.expoPushProjectId)) {
    warnings.push('Expo Push Service project ID is missing/invalid; remote push notifications may not work.');
  }
  if (expo?.updates?.url) {
    warnings.push('Expo Updates URL is still configured, even though remote updates are disabled.');
  }
  return { errors, warnings };
}

function run() {
  const root = path.resolve(__dirname, '..');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { errors, warnings } = verifyAndroidRelease({ app, pkg });
  const android = path.join(root, 'android');
  const wrapper = path.join(android, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

  if (!fs.existsSync(wrapper)) {
    errors.push('Local android/ Gradle wrapper is missing. First generate it with "npm run android:prebuild" (only if android/ does not already exist).');
  }
  warnings.push('Release signing and existing Play upload key must be checked inside Android Studio.');
  for (const message of warnings) console.warn('[Android release warning] ' + message);
  if (errors.length) {
    for (const message of errors) console.error('[Android release blocked] ' + message);
    process.exitCode = 1;
    return;
  }
  console.log('Local Android config checks passed; release signing and device testing are not verified.');
}

if (require.main === module) {
  try { run(); }
  catch {
    console.error('Unable to verify local Android release configuration.');
    process.exitCode = 1;
  }
}

module.exports = { verifyAndroidRelease };

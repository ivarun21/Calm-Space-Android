'use strict';

// Fail fast before an expensive Expo production build or Play submission.
// This checks repo configuration only; it cannot verify Expo ownership,
// signing credentials, real device behavior, or Google Play Console access.
const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_ANDROID_PACKAGE = 'com.calmspace.helpdeskapp';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function verifyAndroidRelease({ app, eas, easignore }) {
  const errors = [];
  const warnings = [];
  const expo = app && app.expo;
  const projectId = expo && expo.extra && expo.extra.eas && expo.extra.eas.projectId;
  const updatesEnabled = expo && expo.updates && expo.updates.enabled !== false;

  if (typeof projectId !== 'string' || !UUID.test(projectId)) {
    errors.push('Missing or invalid expo.extra.eas.projectId. Verify the intended project in your Expo dashboard.');
  }

  if (updatesEnabled) {
    const expectedUrl = typeof projectId === 'string' && UUID.test(projectId)
      ? 'https://u.expo.dev/' + projectId
      : null;
    if (!expectedUrl || expo.updates.url !== expectedUrl) {
      errors.push('Expo Updates URL does not match expo.extra.eas.projectId. Verify Expo project ownership before changing either ID.');
    }
  }

  if (!expo || expo.android?.package !== EXPECTED_ANDROID_PACKAGE) {
    errors.push('Android package differs from the existing Calm Space package. Verify Google Play signing/history before changing it.');
  }

  if (typeof expo?.owner !== 'string' || !expo.owner.trim()) {
    warnings.push('Expo owner is missing. Confirm which account owns the EAS project.');
  }
  if (typeof expo?.slug !== 'string' || !expo.slug.trim()) {
    warnings.push('Expo slug is missing. Confirm the slug with "npx eas-cli project:info" before assigning one.');
  }
  if (!expo?.runtimeVersion) {
    errors.push('Expo runtimeVersion is missing; OTA update compatibility cannot be determined.');
  }

  const production = eas?.build?.production;
  if (production?.android?.buildType !== 'app-bundle') {
    errors.push('Production Android build must generate an AAB (buildType: app-bundle).');
  }
  if (production?.android?.gradleCommand &&
      production.android.gradleCommand !== ':app:bundleRelease') {
    errors.push('Production gradleCommand overrides AAB buildType with a different task.');
  }
  if (production?.channel !== 'production') {
    warnings.push('Production build channel is not "production". Check update routing before release.');
  }
  if (eas?.cli?.appVersionSource !== 'remote') {
    warnings.push('EAS app version source is not remote. Verify Play versionCode increments.');
  }

  // These checks detect common omissions but are not a comprehensive
  // guarantee of what an EAS archive contains. Never commit credentials.
  const patterns = new Set(String(easignore ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#')));
  for (const required of ['.env', '.env.*', 'google-service-account.json',
    'service-account*.json', '*.jks', '*.keystore', '*.p12', '*.key', '*.pem']) {
    if (!patterns.has(required)) {
      errors.push('.easignore is missing the expected credential exclusion: ' + required);
    }
  }
  if (!patterns.has('!.env.example')) {
    warnings.push('The safe .env.example template may not be included in the EAS archive.');
  }
  if (eas?.submit?.production?.android?.serviceAccountKeyPath) {
    warnings.push('EAS Submit uses a LOCAL service-account path. The private key must stay outside Git and be available on the submitting machine (or configure an Expo-stored key).');
  }

  return { errors, warnings };
}

function run() {
  const root = path.resolve(__dirname, '..');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const eas = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  const easignore = fs.readFileSync(path.join(root, '.easignore'), 'utf8');
  const { errors, warnings } = verifyAndroidRelease({ app, eas, easignore });

  warnings.forEach(message => console.warn('[release warning] ' + message));
  if (errors.length) {
    errors.forEach(message => console.error('[release blocked] ' + message));
    console.error('Fix confirmed config issues before running an Android release build.');
    process.exitCode = 1;
    return;
  }

  console.log('Android release config checks passed. Expo ownership, Play Console and signing must still be verified separately.');
}

if (require.main === module) {
  try { run(); }
  catch {
    console.error('Unable to inspect Android release config. Check app.json, eas.json and .easignore.');
    process.exitCode = 1;
  }
}

module.exports = { verifyAndroidRelease };

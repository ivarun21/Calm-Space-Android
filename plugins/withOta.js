/**
 * OTA config plugin (Varun Kumar, Calm Space — 25 Dec 2026 naya).
 *
 * PC par purana generated android/ folder pada rehta hai (git me
 * nahi jata) aur prebuild bina --clean ke purani OTA meta-data
 * saaf nahi karta. Purana certificate/URL/runtime reh jaye to
 * naya APK update chup-chaap reject kar deta hai.
 *
 * Ye plugin har prebuild par final state pakka karta hai: updates
 * on, manifest URL Supabase ota-manifest function (Pages static
 * hai, expo-protocol-version header de nahi sakta, isliye manifest
 * function se aata hai, bundle Pages se), sahi runtimeVersion,
 * purana signing config poora hata, aur launch par native check
 * NEVER — check sirf lib/ota.ts karta hai, ek hi raasta.
 * Saath me build guard: galat setting ho to APK banna ruk jata
 * hai aur wajah saaf dikhti hai.
 */
const fs = require('node:fs');
const path = require('node:path');

const UPDATE_URL =
  'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest';

const STALE_META_DATA = [
  'expo.modules.updates.CODE_SIGNING_CERTIFICATE',
  'expo.modules.updates.CODE_SIGNING_METADATA',
  'expo.modules.updates.EXPO_UPDATES_REQUEST_HEADERS',
  'expo.modules.updates.EXPO_UPDATES_CHANNEL',
];

function applyOta(androidManifest, runtimeVersion) {
  const manifest = androidManifest.manifest;
  const application = Array.isArray(manifest?.application)
    ? manifest.application[0]
    : manifest?.application;
  if (!application) {
    throw new Error('AndroidManifest me <application> nahi mila');
  }
  const wanted = {
    'expo.modules.updates.ENABLED': 'true',
    'expo.modules.updates.EXPO_UPDATE_URL': UPDATE_URL,
    'expo.modules.updates.EXPO_RUNTIME_VERSION': String(runtimeVersion),
    'expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH': 'NEVER',
    'expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS': '0',
  };
  const existing = Array.isArray(application['meta-data'])
    ? application['meta-data']
    : [];
  const kept = existing.filter((entry) => {
    const name = entry && entry.$ && entry.$['android:name'];
    if (!name) return true;
    return !STALE_META_DATA.includes(name) && !(name in wanted);
  });
  for (const [name, value] of Object.entries(wanted)) {
    kept.push({ $: { 'android:name': name, 'android:value': value } });
  }
  application['meta-data'] = kept;
  return androidManifest;
}

const GUARD_MARKER = '// calm-ota-guard';
function gradleGuard(runtimeVersion) {
  return `
${GUARD_MARKER}
tasks.register('verifyOtaConfig') {
    doLast {
        def manifestText = file('src/main/AndroidManifest.xml').text
        def problems = []
        if (!manifestText.contains('${UPDATE_URL}')) {
            problems.add('EXPO_UPDATE_URL ota-manifest function nahi hai')
        }
        if (manifestText.contains('CODE_SIGNING_CERTIFICATE') ||
            manifestText.contains('CODE_SIGNING_METADATA')) {
            problems.add('purana code-signing certificate pada hai')
        }
        if (!manifestText.contains('EXPO_UPDATES_CHECK_ON_LAUNCH') ||
            !manifestText.contains('android:value="NEVER"')) {
            problems.add('launch check NEVER nahi hai (check sirf lib/ota.ts karega)')
        }
        if (!manifestText.contains('android:value="${runtimeVersion}"')) {
            problems.add('EXPO_RUNTIME_VERSION ${runtimeVersion} nahi hai')
        }
        if (!problems.empty) {
            throw new GradleException(
                'OTA config purani hai: ' + problems.join('; ') +
                '. Pehle CMD me chalao: npx expo prebuild --platform android' +
                ' (bina --clean), phir APK banao.')
        }
    }
}
tasks.matching { it.name.startsWith('assemble') || it.name.startsWith('bundle') }
    .configureEach { dependsOn 'verifyOtaConfig' }
`;
}

function withOta(config) {
  // Lazy require: test bina node_modules ke bhi applyOta jaanch sake.
  const {
    withAndroidManifest,
    withDangerousMod,
  } = require('expo/config-plugins');
  const runtimeVersion = config.runtimeVersion;
  if (!runtimeVersion || typeof runtimeVersion !== 'string') {
    throw new Error('withOta: app.json me runtimeVersion string chahiye');
  }
  config = withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyOta(modConfig.modResults, runtimeVersion);
    return modConfig;
  });
  config = withDangerousMod(config, [
    'android',
    (modConfig) => {
      const buildGradle = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'build.gradle',
      );
      if (fs.existsSync(buildGradle)) {
        let contents = fs.readFileSync(buildGradle, 'utf8');
        const markerIndex = contents.indexOf(GUARD_MARKER);
        if (markerIndex >= 0) {
          contents = contents.slice(0, markerIndex).trimEnd() + '\n';
        }
        // Purane bridge guard ka bacha hua hissa bhi hatao.
        const oldIndex = contents.indexOf('// calm-ota-bridge-guard');
        if (oldIndex >= 0) {
          contents = contents.slice(0, oldIndex).trimEnd() + '\n';
        }
        fs.writeFileSync(
          buildGradle,
          contents.trimEnd() + '\n' + gradleGuard(runtimeVersion),
        );
      }
      return modConfig;
    },
  ]);
  return config;
}

module.exports = withOta;
module.exports.applyOta = applyOta;
module.exports.gradleGuard = gradleGuard;
module.exports.UPDATE_URL = UPDATE_URL;

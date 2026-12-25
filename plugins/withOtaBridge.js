/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Phone update bridge ka sabse bada chup-chaap fail: PC par purana
 * generated android/ folder pada rehta hai (git me nahi jata), aur
 * prebuild bina --clean ke purani OTA meta-data saaf nahi karta.
 * Pehle signed route tha (certificate APK me, Supabase manifest),
 * phir bina-secret GitHub Pages route ho gaya — lekin Pages static
 * hai, expo-protocol-version header de hi nahi sakta, aur
 * expo-updates bina us header ke manifest ko legacy keh kar reject
 * kar deta hai. Isliye URL wapas Supabase ota-manifest function hai:
 * bundle/assets Pages par, manifest function se header ke saath,
 * secret ho to signed, na ho to bina signature. Agar purane android/
 * me CODE_SIGNING_CERTIFICATE ya purana EXPO_UPDATE_URL reh jaye to
 * naya APK update ko chup-chaap reject kar deta hai
 * aur update phone par kabhi nahi aata, chahe kitne APK bana lo.
 *
 * Ye plugin har prebuild par final state zabardasti sahi karta hai:
 * updates enabled, sahi manifest URL (Supabase function, jo
 * expo-protocol-version header deta hai), sahi runtimeVersion,
 * launch par check, aur purana code-signing config poori tarah hata
 * deta hai. Isliye stale android/ ho tab bhi APK sahi banta hai.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withDangerousMod,
} = require('expo/config-plugins');

const UPDATE_URL =
  'https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest';

// Purane signed route ki meta-data: ek bhi reh gayi to phone
// unsigned manifest reject kar dega.
const STALE_META_DATA = [
  'expo.modules.updates.CODE_SIGNING_CERTIFICATE',
  'expo.modules.updates.CODE_SIGNING_METADATA',
  'expo.modules.updates.EXPO_UPDATES_REQUEST_HEADERS',
  'expo.modules.updates.EXPO_UPDATES_CHANNEL',
];

function applyOtaBridge(androidManifest, runtimeVersion) {
  const manifest = androidManifest.manifest;
  if (!manifest) {
    throw new Error('AndroidManifest has no <manifest> element');
  }
  const application = Array.isArray(manifest.application)
    ? manifest.application[0]
    : manifest.application;
  if (!application) {
    throw new Error('AndroidManifest has no <application> element');
  }

  const wanted = {
    'expo.modules.updates.ENABLED': 'true',
    'expo.modules.updates.EXPO_UPDATE_URL': UPDATE_URL,
    'expo.modules.updates.EXPO_RUNTIME_VERSION': String(runtimeVersion),
    // Varun, 25 Dec 2026: toggle gate hata, OTA sab phone me.
    // Launch par native check bhi chale taaki JS poll kisi wajah
    // se ruk jaye to bhi update phone tak pahunch jaye.
    'expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH': 'ALWAYS',
    'expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS': '0',
  };

  const existing = Array.isArray(application['meta-data'])
    ? application['meta-data']
    : [];
  const kept = existing.filter((entry) => {
    const name = entry && entry.$ && entry.$['android:name'];
    if (!name) return true;
    // Stale signing config aur purani OTA values dono hatao;
    // sahi values neeche dobara likhi jati hain, duplicate nahi banta.
    return !STALE_META_DATA.includes(name) && !(name in wanted);
  });

  for (const [name, value] of Object.entries(wanted)) {
    kept.push({ $: { 'android:name': name, 'android:value': value } });
  }
  application['meta-data'] = kept;
  return androidManifest;
}

// Build guard: agar PC par purana android/ pada hai aur prebuild
// chalaye bina seedha Android Studio se APK ban jaye, to purani
// OTA setting (Supabase URL / certificate / purana runtime) APK
// me chali jati hai aur update phone par kabhi nahi aata — yahi
// baar-baar hua. Ye guard har Android build par AndroidManifest
// jaanchta hai aur galat setting ho to build wahi rok kar saaf
// wajah batata hai, chup-chaap toota APK nahi banne deta.
const GRADLE_GUARD_MARKER = '// calm-ota-bridge-guard';
function gradleGuard(runtimeVersion) {
  return `
${GRADLE_GUARD_MARKER}
tasks.register('verifyOtaBridgeConfig') {
    doLast {
        def manifestFile = file('src/main/AndroidManifest.xml')
        def manifestText = manifestFile.text
        def problems = []
        if (!manifestText.contains('expo.modules.updates.EXPO_UPDATE_URL') ||
            !manifestText.contains('${UPDATE_URL}')) {
            problems.add('EXPO_UPDATE_URL sahi ota-manifest function nahi hai')
        }
        if (manifestText.contains('CODE_SIGNING_CERTIFICATE') ||
            manifestText.contains('CODE_SIGNING_METADATA')) {
            problems.add('purana code-signing certificate AndroidManifest me pada hai')
        }
        if (!manifestText.contains('expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH') ||
            !manifestText.contains('android:value="ALWAYS"')) {
            problems.add('launch par native update check ALWAYS nahi hai (update phone tak nahi pahunchega)')
        }
        if (!manifestText.contains('expo.modules.updates.EXPO_RUNTIME_VERSION') ||
            !manifestText.contains('android:value="${runtimeVersion}"')) {
            problems.add('EXPO_RUNTIME_VERSION ${runtimeVersion} nahi hai')
        }
        if (!problems.empty) {
            throw new GradleException(
                'OTA bridge config purani hai: ' + problems.join('; ') +
                '. Pehle CMD me chalao: npx expo prebuild --platform android' +
                ' (bina --clean), phir APK banao.')
        }
    }
}
tasks.matching { it.name.startsWith('assemble') || it.name.startsWith('bundle') }
    .configureEach { dependsOn 'verifyOtaBridgeConfig' }
`;
}

function withOtaBridge(config) {
  const runtimeVersion = config.runtimeVersion;
  if (!runtimeVersion || typeof runtimeVersion !== 'string') {
    throw new Error(
      'withOtaBridge: app.json me runtimeVersion string hona chahiye',
    );
  }
  config = withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyOtaBridge(modConfig.modResults, runtimeVersion);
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
        const markerIndex = contents.indexOf(GRADLE_GUARD_MARKER);
        if (markerIndex >= 0) {
          contents = contents.slice(0, markerIndex).trimEnd() + '\n';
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

module.exports = withOtaBridge;
module.exports.applyOtaBridge = applyOtaBridge;
module.exports.gradleGuard = gradleGuard;
module.exports.UPDATE_URL = UPDATE_URL;

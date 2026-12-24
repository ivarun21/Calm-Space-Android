/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Phone update bridge ka sabse bada chup-chaap fail: PC par purana
 * generated android/ folder pada rehta hai (git me nahi jata), aur
 * prebuild bina --clean ke purani OTA meta-data saaf nahi karta.
 * Pehle signed route tha (certificate APK me, Supabase manifest),
 * phir bina-secret GitHub Pages route ho gaya. Agar purane android/
 * me CODE_SIGNING_CERTIFICATE ya purana EXPO_UPDATE_URL reh jaye to
 * naya APK unsigned Pages manifest ko chup-chaap reject kar deta hai
 * aur update phone par kabhi nahi aata, chahe kitne APK bana lo.
 *
 * Ye plugin har prebuild par final state zabardasti sahi karta hai:
 * updates enabled, sahi Pages manifest URL, sahi runtimeVersion,
 * launch par check, aur purana code-signing config poori tarah hata
 * deta hai. Isliye stale android/ ho tab bhi APK sahi banta hai.
 */
const { withAndroidManifest } = require('expo/config-plugins');

const UPDATE_URL =
  'https://ivarun21.github.io/Calm-Space-Android/manifest.json';

// Purane signed route ki meta-data: ek bhi reh gayi to phone
// unsigned manifest reject kar dega.
const STALE_META_DATA = [
  'expo.modules.updates.CODE_SIGNING_CERTIFICATE',
  'expo.modules.updates.CODE_SIGNING_METADATA',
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

function withOtaBridge(config) {
  const runtimeVersion = config.runtimeVersion;
  if (!runtimeVersion || typeof runtimeVersion !== 'string') {
    throw new Error(
      'withOtaBridge: app.json me runtimeVersion string hona chahiye',
    );
  }
  return withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyOtaBridge(modConfig.modResults, runtimeVersion);
    return modConfig;
  });
}

module.exports = withOtaBridge;
module.exports.applyOtaBridge = applyOtaBridge;
module.exports.UPDATE_URL = UPDATE_URL;

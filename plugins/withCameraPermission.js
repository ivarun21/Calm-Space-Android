/**
 * Local Expo config plugin (Varun Kumar, Calm Space).
 *
 * Community Create New Post has Camera Photo / Camera Video. An
 * earlier build set expo-image-picker "cameraPermission": false,
 * which wrote tools:node="remove" for CAMERA into the generated
 * AndroidManifest. A later prebuild without --clean does not clean
 * that stale line up, so the manifest merger kept stripping CAMERA
 * (and RECORD_AUDIO for video sound) even after the config was
 * fixed — tapping Camera Photo then failed instantly with
 * "Camera permission is off" and no system dialog ever appeared.
 *
 * This plugin runs on every prebuild and forces the final state:
 * CAMERA + RECORD_AUDIO declared as plain uses-permission entries,
 * any stale tools:node="remove" dropped, duplicates merged.
 */
const { withAndroidManifest } = require('expo/config-plugins');

const CAMERA_PERMISSIONS = [
  'android.permission.CAMERA',
  'android.permission.RECORD_AUDIO',
];

function applyCameraPermission(androidManifest) {
  const manifest = androidManifest.manifest;
  if (!manifest) {
    throw new Error('AndroidManifest has no <manifest> element');
  }
  // The tools namespace must exist before any tools:* attribute is
  // read or removed; prebuild templates normally declare it.
  manifest.$ = manifest.$ || {};
  if (!manifest.$['xmlns:tools']) {
    manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  }

  const existing = Array.isArray(manifest['uses-permission'])
    ? manifest['uses-permission']
    : [];
  const kept = [];
  const seen = new Set();

  for (const entry of existing) {
    const name = entry && entry.$ && entry.$['android:name'];
    if (name && CAMERA_PERMISSIONS.includes(name)) {
      // Drop duplicates; the clean entry is re-added below so no
      // stale tools:node="remove" can survive a non-clean prebuild.
      continue;
    }
    if (name) {
      if (seen.has(name)) continue;
      seen.add(name);
    }
    kept.push(entry);
  }

  for (const permission of CAMERA_PERMISSIONS) {
    kept.push({ $: { 'android:name': permission } });
  }

  manifest['uses-permission'] = kept;
  return androidManifest;
}

function withCameraPermission(config) {
  return withAndroidManifest(config, (modConfig) => {
    modConfig.modResults = applyCameraPermission(modConfig.modResults);
    return modConfig;
  });
}

module.exports = withCameraPermission;
module.exports.applyCameraPermission = applyCameraPermission;
module.exports.CAMERA_PERMISSIONS = CAMERA_PERMISSIONS;

# Release optimization (Play Console scores)

Play Console reported the old production bundle (16) as Optimization: Low —
obfuscation 34%, code shrinking 38%, resource shrinking 38%, DEX 5.6 MB,
download 57–60 MB, no deobfuscation file. Audit and fixes, 18 Dec 2026.

## Already in place before this batch

- `expo-build-properties`: `enableMinifyInReleaseBuilds` and
  `enableShrinkResourcesInReleaseBuilds` were already true and reach the
  generated `android/gradle.properties` (verified by a clean prebuild in a
  temp copy; `android/app/build.gradle` reads them into the release type).
- `plugins/withProguardRules` appends repo-root `proguard-rules.pro` into the
  generated project on every prebuild (verified in the same prebuild).
- Hermes bytecode, production console stripping, 4 ABIs (Play splits per
  device, so ABI count does not add to one phone's download).

## Changed in this batch

- Generated release build now uses `proguard-android-optimize.txt` instead of
  the RN template's `proguard-android.txt` (which carries `-dontoptimize`).
  The plugin rewrites it on prebuild; covered by
  `__tests__/proguardOptimization.test.js`.
- Broad keeps (`com.facebook.react.**`, `expo.modules.**`, Reanimated, Skia,
  Hermes, community native libs) gained `allowoptimization`: names and
  members stay (JNI/reflection safe), R8 may optimize method bodies.
  These namespaces are deliberately NOT narrowed further — the v20 AAB
  mapping shows why the scores are low (expo.modules: 4,304 classes, 382
  renamed; com.facebook.react: 1,978 / 368; com.swmansion: 564 / 84), but
  narrowing them risks release-only crashes that only a device test catches.
- Removed the broad Firebase keep. FCM is transitive via expo-notifications;
  its service is manifest-declared (R8 keeps manifest components) and the
  Firebase AAR ships consumer rules, so unused Firebase code can now shrink.
- Removed three dependencies with zero imports in app code (autolinking was
  still shipping their native code): `@react-native-picker/picker`,
  `react-native-chart-kit`, `@react-native-community/datetimepicker`
  (plugin entry removed from app.json too). The release preflight script
  blocks them returning unused.
- `enablePngCrunchInReleaseBuilds: true` set explicitly (was already the
  generated default) and gated in `scripts/check-android-release.cjs`.

## Mapping / deobfuscation file

No manual upload needed: the signed AAB already embeds it at
`BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`
(verified inside the v20 AAB, 48 MB uncompressed). Play reads it from the
bundle, so the next upload should show a deobfuscation file automatically.
If Console ever says none is attached for a release, upload manually:
Play Console → the release → App bundles → the bundle → ⋮ → Upload
deobfuscation file → pick
`android/app/build/outputs/mapping/release/mapping.txt` from the build PC.

## Assets audit (report only — nothing deleted)

Repo `assets/` is 16 MB, but unreferenced files do not enter the AAB
(Metro bundles only required assets; verified against the v20 AAB contents).
Unreferenced in code, ~11.2 MB total, biggest first: `assets/sounds/lofi.mp3`
6.25 MB (not in the AAB), mandala source SVGs + path txt files under
`assets/images/mandalas/original/svgs/` ~3.4 MB and `assets/resized_200/`
+ `assets/resized_300/` ~1.45 MB (mandala artwork sources — do not delete
without explicit approval), duplicate `assets/images/logo.png` 106 KB
(app uses logo2.png), five small unused icons ~46 KB. Deleting these only
shrinks the repo, not the download. What does ship: Agbalumo font 1.71 MB
(0.90 MB compressed), Tinos 0.45 MB, profile photos, mandala JPEGs.
Font subsetting Agbalumo is the only asset change that would cut download
size; it needs a binary replacement, so it is a separate approved step.

## Not changed, with reasons

- `enableBundleCompression` (expo-build-properties) stays off: smaller
  bundle but slower startup; startup speed was prioritised.
- `expo-dev-client` and `expo-updates` have no JS imports but are part of
  the dev/update setup; removing them changes native behaviour and needs a
  device-tested build, so they stay until decided separately.
- Native libraries (Skia ~11 MB, React Native ~6.3 MB, Hermes ~2.1 MB per
  ABI) dominate download size; they are required by features in use.

## Verify after the next build

Pull, `npm install`, `npx expo prebuild --platform android` (never
`--clean`), build the signed AAB in Android Studio, install the release
APK on a phone and check login, chat, booking, community upload, mood,
SOS and notifications before uploading — R8 changes only show in release
builds. Then compare the new bundle's optimization scores in Console.

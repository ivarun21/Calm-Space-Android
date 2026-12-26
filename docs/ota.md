# OTA update (bina naya APK)

Varun ka order (25 Dec 2026): purana OTA aur Phone Updates system
poora hata kar naya banaya gaya. Ab ek hi seedha raasta hai —
koi toggle, phone select ya Update All nahi. GitHub par jo jayega,
woh har phone mein update ho jayega.

## Kaise chalta hai
1. `ui-ux` branch par GitHub push hota hai.
2. GitHub Actions (`.github/workflows/ota.yml`) JS bundle banakar
   GitHub Pages par publish kar deta hai:
   https://ivarun21.github.io/Calm-Space-Android/manifest.json
   Push se publish tak kareeb 1.5 minute lagta hai — yahi sabse
   bada time hai, isse kam GitHub par bundle bane bina nahi hoga.
3. Phone manifest Supabase `ota-manifest` function se leta hai
   (Pages `expo-protocol-version` header de nahi sakta, isliye
   manifest function se, bundle Pages se). Function ka URL app
   mein wahi purana hai, taaki lage hue phone bhi update le sakein.
4. App khulte hi, foreground aane par, aur khuli ho to har
   5 second mein peeche check hota hai (`lib/ota.ts`). Naya update
   mile to download karke turant lag jata hai. Fail ho to chup
   chaap agli check par phir try — user ko error nahi dikhta.

Expo/EAS server use nahi hota, isliye Expo OTA limit ka asar nahi.

## Ek baar ka setup (naya APK banate time)
1. PC par `C:\CS` mein CMD: `git pull`
2. `npm install --legacy-peer-deps`
3. `npx expo prebuild --platform android` (--clean kabhi nahi;
   `plugins/withOta.js` purani OTA setting khud saaf kar deta hai,
   aur galat setting ho to build wahi ruk kar wajah batata hai)
4. Android Studio se release signed APK (wahi keystore, alias
   key0). Run button wala debug build nahi — usme update band
   rehta hai.
5. Supabase function badle to dashboard mein
   `supabase/functions/ota-manifest/index.ts` paste karke Deploy
   karo, Verify JWT OFF rakho. Check:
   `.../functions/v1/ota-manifest?health=1` par `v: 3` aana chahiye.

## Dhyaan
- Sirf JS/UI/design/logic OTA se jata hai. Naya native module,
  permission ya SDK change ho to runtimeVersion badha kar ek baar
  naya APK/AAB banana padega.
- APK jis commit se bana hai, usi ka update "naya" nahi mana jata;
  uske baad wala push hi update bankar aayega.
- Internet na ho to app waise hi chalti hai, agli baar try hota hai.

- OTA publish dobara chalaya gaya: 26 Dec 2026.

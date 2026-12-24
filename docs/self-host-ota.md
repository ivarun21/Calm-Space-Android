# Self-host OTA update (Expo limit ke bina)

24 Dec 2026 ko Expo free plan ki 60 minute/month CI limit khatm ho
gayi, isliye OTA update ab apne server se jata hai. Expo Go nahi
chahiye; normal release APK hi update leta hai.

## Flow

1. `ui-ux` branch par push hota hai.
2. GitHub Actions (`.github/workflows/self-host-ota.yml`) Android
   bundle export karta hai: `npx expo export --platform android`.
3. `scripts/build-ota-manifest.cjs` bundle + assets ko content-hash
   naam se rakhta hai aur expo-updates protocol wala `manifest.json`
   banata hai (har asset ka MD5 key + SHA-256 hash, runtime version,
   commit se bana update id).
4. Poora folder GitHub Pages par publish hota hai:
   `https://ivarun21.github.io/Calm-Space-Android/manifest.json`
5. Phone par app khulte hi `lib/otaUpdate.ts` peeche check +
   download karta hai; update agle app open par lag jata hai. App
   beech me band ya zabardasti restart nahi hota.

Repo public hai, isliye GitHub Actions minutes par Expo wali
60-minute cap nahi lagti. GitHub Pages ki apni soft limits hain
(site size / bandwidth), roz ke publish ke liye woh rukawat nahi
banti. Tez-tez push aaye to purana publish cancel hokar sabse naya
commit hi aage jata hai.

## Ek baar ka setup (zaroori)

1. GitHub repo Settings -> Pages -> Build and deployment ->
   Source: **GitHub Actions** select karo. Ye ek baar karna hai,
   bina iske workflow deploy step par rukega.
2. Naya APK ek baar build karke phone me lagao. Is build me naya
   manifest URL aur runtime version `2.0.4` (versionCode 24) hai.
   Purana APK (runtime 2.0.3, Expo server wala) ye update nahi lega.
3. Uske baad har `ui-ux` push background update ban jayega.

## Dhyaan rahe

- Native change (naya native module, permission, SDK, icon, app
  naam) OTA se nahi jata. Tab `runtimeVersion` + `version` +
  `versionCode` badha kar naya APK/AAB banana padega, aur manifest
  bhi naye runtime ke liye publish hoga.
- Rollback: galat update chala jaye to us commit ko revert karke
  push kar do; naya manifest purane code ke saath publish ho jayega
  aur phone use naya update samajh kar le lega.
- Security: manifest HTTPS se aata hai aur har asset ka SHA-256
  hash phone par verify hota hai. Manifest par alag code-signing
  signature abhi nahi hai, isliye repo write access hi publish
  access hai — `ui-ux` par push sirf bharosemand logo ko do.
- iOS app alag repo se banti hai; ye route sirf Android APK ke
  liye hai.

## Code signing (24 Dec 2026 se)

Unsigned manifest ka risk tha: GitHub push access compromise ho to
galat bundle sabke phone me ja sakta tha. Ab manifest signed hai.

- `certs/certificate.pem` APK ke andar embed hota hai
  (`app.json` -> `updates.codeSigningCertificate`, keyid `main`,
  alg `rsa-v1_5-sha256`). Phone signature verify karke hi update
  leta hai; galat/unsigned update reject ho jata hai.
- Private key (`keys/private-key.pem`, gitignored) repo/GitHub me
  kabhi nahi jati. Woh sirf Supabase secret
  `OTA_SIGNING_PRIVATE_KEY` me rehti hai.
- Phone ab manifest Supabase Edge Function se leta hai:
  `https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest`
  Function GitHub Pages wala `manifest.json` exact bytes me sign
  karke multipart response deta hai. Bundle/assets Pages par hi
  rehte hain, `ui-ux` push wala unlimited flow waisa hi hai.
- Certificate badla to naya APK/AAB build lagega (runtime 2.0.5,
  versionCode 25 se ye setup chalu hai).

Ek baar ka live setup (final build se pehle):

1. Supabase secret lagao: `OTA_SIGNING_PRIVATE_KEY` =
   `keys/private-key.pem` ka poora content.
2. Function deploy karo (public manifest, login nahi):
   `supabase functions deploy ota-manifest --no-verify-jwt`
3. Private key ka surakshit backup rakho. Key kho gayi ya leak ho
   gayi to naya certificate + naya Play build lagega.

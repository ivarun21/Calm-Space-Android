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
5. Phone manifest seedha Pages se nahi, Supabase Edge Function
   `ota-manifest` se leta hai
   (`https://jkkpeutduevzuelhlxnk.supabase.co/functions/v1/ota-manifest`).
   Wajah: Pages static hai, `expo-protocol-version` response header
   de hi nahi sakta, aur expo-updates bina us header ke manifest ko
   legacy keh kar reject kar deta hai — 2.0.6 APK par isiliye update
   kabhi aaya hi nahi, toast bhi nahi. Function wahi Pages manifest
   header ke saath deta hai (secret ho to signed, na ho to bina
   signature, 503 kabhi nahi). Bundle/assets Pages se hi aate hain.
6. Phone par app khulte hi `lib/otaUpdate.ts` peeche check +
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
2. Supabase function `ota-manifest` ka latest code deploy karo
   (verify-jwt OFF) aur endpoint 200 + `expo-protocol-version: 1`
   header deta hai ye verify karo.
3. Naya APK ek baar build karke phone me lagao. Is build me naya
   manifest URL aur runtime version `2.0.7` (versionCode 27) hai.
   Purana APK (2.0.6 Pages wala / 2.0.5 signed wala / 2.0.3 Expo
   wala) ye update nahi lega.
4. Uske baad har `ui-ux` push background update ban jayega.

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

## Code signing: abhi band hai (24 Dec 2026)

Signed route try kiya tha: certificate APK me (runtime 2.0.5),
manifest Supabase Edge Function `ota-manifest` se sign hokar aata
tha. Lekin Supabase secret `OTA_SIGNING_PRIVATE_KEY` live lag nahi
paya, function har baar 503 deta raha aur phone tak update pahuncha
hi nahi. Phir runtime 2.0.6 me manifest seedha GitHub Pages se
rakha, lekin Pages `expo-protocol-version` header de nahi sakta
aur expo-updates bina header ke manifest reject kar deta hai, isliye
wo bhi kabhi phone tak nahi gaya. Runtime 2.0.7 se manifest wapas
`ota-manifest` function se aata hai, lekin ab secret zaroori nahi:
secret ho to signed, na ho to bina signature, 503 kabhi nahi.

- `certs/certificate.pem` aur `supabase/functions/ota-manifest/`
  repo me rakhe hain; private key `keys/private-key.pem`
  (gitignored) repo/GitHub me kabhi nahi jati.
- Signing wapas lagana ho to pehle secret live lagao aur function
  200 deta hai ye verify karo, phir `app.json` me certificate +
  function URL + naya runtime badha kar naya APK/AAB banao.
  Aadha config (certificate hai, signed manifest nahi) har update
  rok deta hai; preflight script use build par hi rokta hai.

# Phone update bridge (bina naya APK, bina Expo limit)

## Ye kaise kaam karta hai
1. Muse `ui-ux` branch par GitHub push karta hai.
2. GitHub Actions workflow `self-host-ota.yml` app ka JS bundle banakar
   GitHub Pages par publish kar deta hai:
   https://ivarun21.github.io/Calm-Space-Android/manifest.json
3. Phone par laga APK (expo-updates ke saath) app khulte hi aur
   foreground aane par wahi manifest check karta hai, naya update
   peeche download karta hai, aur app abhi khuli ho to wahi laga
   deta hai. App chal rahi ho to agle open par lag jata hai.
Expo/EAS server use nahi hota, isliye Expo OTA limit ka koi asar nahi.

## Pehle kyun fail hua (sachhi wajah)
- Pehla route signed tha: certificate APK ke andar, manifest Supabase
  se. Uska secret live nahi laga, server 503 deta raha, update phone
  tak pahuncha hi nahi.
- Phir route badal kar bina-secret GitHub Pages kar diya, par PC par
  purana generated `android/` folder pada tha. Prebuild bina
  `--clean` ke purani OTA meta-data (certificate, purana URL, purana
  runtime) saaf nahi karta, isliye naye APK bhi purani setting leke
  bante rahe aur unsigned manifest chup-chaap reject hota raha.
  Error bhi kahin dikhta nahi tha, isliye wajah samajh nahi aayi.
- Ab `plugins/withOtaBridge.js` har prebuild par purani OTA
  meta-data hata kar sahi URL/runtime likh deta hai, aur update
  check fail ho to app me ek baar message dikhta hai.

## 24 Dec shaam ko phir kyun fail hua
- Server taraf sab sahi tha: manifest live, runtime 2.0.6, saare
  asset/hash jaanche gaye. Fail phone taraf tha — APK me baked
  purani setting (Supabase URL jo 503 deta tha, ya certificate),
  kyunki prebuild chalaye bina APK ban jaye to purana android/
  wahi setting le jata hai.
- Ab teen pakke bandobast hain: (1) build guard — galat OTA
  setting ho to APK banna hi ruk jayega aur wajah dikhegi;
  (2) purane asset server par bache rehte hain, cached manifest
  ka download 404 nahi hoga; (3) update fail ho to asli error
  app me dikhega, generic message nahi.
- Supabase ota-manifest function bhi ab secret na ho to 503 ki
  jagah manifest deta hai (deploy ke baad).

## Ek baar ka pakka setup (Varun)
1. Phone se purana Calm Space app **uninstall** karo (purana data
   server par hai, login par wapas aa jayega). Ye isliye ki purane
   APK ki bachi hui update setting naye se takraye nahi.
2. PC par `C:\CS` mein CMD kholo: `git pull`
3. `npm install --legacy-peer-deps`
4. `npx expo prebuild --platform android`  (--clean kabhi nahi;
   bridge plugin purani setting khud saaf kar dega)
5. Android Studio se **release** signed APK banao (wahi keystore,
   alias key0). Dhyaan: upar wala Run button debug build chalata
   hai, usme update bridge band rehta hai — hamesha signed release
   APK hi phone par lagana hai.
6. APK phone par install karo, app kholo, login karo.
7. Test: Muse ko bolo ek chhota dikhne wala change push kare.
   Push ke baad server par update aane me 2-5 minute, aur GitHub
   Pages cache ki wajah se phone ko dikhne me kabhi-kabhi 10 minute
   tak lag sakte hain. Phir app band karke dobara kholo —
   "Downloading update" message aayega aur change dikhega.
   Agar "Update check failed" aaye to wahi asli wajah hai, Muse
   ko batao, chup-chaap fail ab nahi hoga.

## Dhyaan
- Sirf JS/UI/design/logic wale change OTA se jate hain.
- Naya native module, permission ya SDK change ho to ek baar naya
  APK/AAB banana padega aur runtimeVersion badhana padega. Runtime
  badle bina native change push mat karo, purana APK use lega nahi.
- APK jis commit se bana hai, usi ka update "naya" nahi mana jata;
  uske **baad** wala push hi phone par update bankar aayega.
- Internet chahiye update download ke liye; na ho to app waise hi
  chalti hai, agli baar phir try hota hai.

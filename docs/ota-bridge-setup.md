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

## Ek baar ka setup (Varun)
1. PC par `C:\CS` mein CMD kholo: `git pull`
2. `npm install --legacy-peer-deps`
3. `npx expo prebuild --platform android`  (--clean kabhi nahi)
4. Android Studio se signed APK banao (wahi keystore, alias key0),
   phone par install karo. Play wala version pehle uninstall karna
   pad sakta hai (signing alag hai).
5. App kholo, login karo. Bas — iske baad har GitHub push ka update
   bina naya APK banaye phone par aa jayega.

## Dhyaan
- Sirf JS/UI/design/logic wale change OTA se jate hain.
- Naya native module, permission ya SDK change ho to ek baar naya
  APK/AAB banana padega aur runtimeVersion badhana padega.
- Internet chahiye update download ke liye; na ho to app waise hi
  chalti hai, agli baar phir try hota hai.

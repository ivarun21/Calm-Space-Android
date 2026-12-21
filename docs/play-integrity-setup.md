# Play Integrity setup

Play Integrity Google ko poochhta hai: ye app asal Play Store wali hai
ya nahi, aur phone asli/genuine hai ya nahi. App token leta hai,
server (`supabase/functions/verify-integrity`) Google se verdict
jaanchta hai. Abhi ye sirf verdict deta hai, kisi ko rokta nahi —
student ke purane/custom phone par galat rok na lage, isliye pehle
verdict dekhna hai, rok baad mein kisi server-side action par lagegi.

Code taiyaar hai. Live karne ke liye ye setup chahiye, is kram mein:

1. **Play Console** (Dashmesh Educational Trust account, madam ke paas):
   Calm Spaces SGTU > Protected with Play > Play Integrity >
   Google Cloud project link karo (naya project bana sakte ho).
   Wahan dikhne wala **cloud project number** note karo.
2. **Google Cloud Console** usi project mein:
   APIs & Services mein **Google Play Integrity API** enable karo.
3. Usi project mein **service account** banao (koi bada role mat do),
   uski **JSON key** download karo. Ye key secret hai — chat/GitHub
   mein kabhi nahi.
4. **Supabase** (calm app project) mein secret rakho aur function deploy karo:
   - Secret naam: `GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT`
     (poori JSON key ki value)
   - Optional secret: `PLAY_INTEGRITY_PACKAGE_NAME`
     (na rakho to `com.calmspace.helpdeskapp` chalega)
   - Edge Function `verify-integrity` deploy karo.
5. **App code**: `app.json` ke `extra.playIntegrityCloudProjectNumber`
   mein step 1 wala project number (sirf ank, string mein) daalo.
6. Pull, `npm install`, `npx expo prebuild --platform android`
   (`--clean` kabhi nahi), nayi signed build. Play Integrity asal
   verdict sirf Play se install hui (ya internal testing) build par
   deta hai; seedha APK install karne par app verdict
   `UNRECOGNIZED_VERSION` aayega, ye galti nahi hai.
7. **Check**: internal testing build se login karke app kholo.
   Server verdict mein `appVerdict: PLAY_RECOGNIZED` aur device
   verdict mein `MEETS_DEVICE_INTEGRITY` aaye to setup sahi hai.

Dhyaan rahe:

- Project number khaali rehne tak app chup-chaap check chhod deta hai,
  app kabhi rukta nahi.
- Google ki muft seema roz 10,000 token decode ki hai; din mein ek
  user ki ek hi jaanch hoti hai, usi din dobara app khulne par
  jaanch nahi hoti, isliye seema bachi rehti hai.
- Service account key leak ho jaye to Google Cloud se key delete
  karke nayi banao aur Supabase secret badal do.

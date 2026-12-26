# Passkey setup (code taiyaar, live setup baaki)

Passkey matlab fingerprint/face/device PIN se login, password yaad
rakhe bina. Code side jud gaya hai, lekin asal login tabhi chalega
jab neeche wale bahari kadam poore hon. Tab tak app mein passkey
button nahi dikhta aur password login waise hi chalta hai.

## Pehle faisla: relying-party domain

Passkey ek domain se bandha hota hai. Domain badla to bane hue
saare passkey bekaar ho jayenge, isliye pehle sahi domain chuno:

- Sabse sahi: university ka domain, jaise
  `calmspaces.sgtuniversity.ac.in`. Iske liye university/Vercel
  par `/.well-known/assetlinks.json` rakhna hoga.
- Apna domain (DriveIQ) chal sakta hai, par passkey prompt mein
  wahi naam dikhega, university wala nahi.

## Kadam, isi kram mein

1. Supabase Dashboard -> Authentication -> Passkeys:
   Enable on karo. Relying Party ID = chuna hua bare domain
   (bina `https://`). Origins mein domain ka HTTPS origin aur
   Android origin `android:apk-key-hash:<base64url SHA-256>`
   daalo. Hash release signing certificate se banta hai; Play
   app-signing certificate aur upload key dono ke hash daalne
   pad sakte hain.
2. Domain par `https://<domain>/.well-known/assetlinks.json`
   rakho:

   ```json
   [{
     "relation": [
       "delegate_permission/common.handle_all_urls",
       "delegate_permission/common.get_login_creds"
     ],
     "target": {
       "namespace": "android_app",
       "package_name": "com.calmspace.helpdeskapp",
       "sha256_cert_fingerprints": ["<RELEASE SHA-256 FINGERPRINT>"]
     }
   }]
   ```

   Fingerprint Play Console ke app-signing certificate se lo.
   File seedha JSON khule, login page/HTML nahi.
3. App ki `.env` mein `EXPO_PUBLIC_PASSKEY_RP_ID=<bare domain>`
   daalo.
4. `npm install`, phir `npx expo prebuild --platform android`
   (kabhi `--clean` nahi), nayi signed APK/AAB banao.
5. Phone par test: pehle password se login, Settings -> Passkey
   -> Add a passkey. Phir sign out karke Login -> Sign in with
   passkey. Android 9 (API 28) se purane phone par passkey nahi
   chalega, wahan password hi rahega.
6. Naye phone par passkey login ke baad private data ke liye
   recovery PIN gate aayega, kyunki private-data key password se
   banti hai. Ye jaan-bujh kar hai, data band nahi hoga.

## Sachhai

- Supabase passkey API abhi beta/experimental hai, isliye
  `@supabase/supabase-js` exact version par pin hai. Upgrade par
  passkey dobara test karna hoga.
- iOS ke liye alag se Associated Domains entitlement aur
  `apple-app-site-association` file chahiye hogi.

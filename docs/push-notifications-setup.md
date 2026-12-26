# Closed-app push notifications — setup (26 Dec 2026)

Code taiyaar hai: token save/logout/refresh, send-push Edge Function,
saare event (message, booking, community, announcement, help, SOS,
report, report karwai, naya user), mood 6 local, motivational quotes
local (5:00 Good Morning, 9/12/15/18 quote, 21:30 Good Night, 4 din cycle).

Band app par push tabhi aayega jab ye native setup ho jaye:
1. Firebase Console mein project banao (ya maujooda), Android app
   com.calmspace.helpdeskapp jodo, google-services.json download karo.
2. google-services.json repo root mein rakho aur app.json android mein
   "googleServicesFile": "./google-services.json" jodo.
3. Firebase se service account key (FCM V1) lekar Expo project
   credentials mein upload karo (expo.dev > project > Credentials >
   Android > FCM V1 service account key). Bina iske Expo push
   Android par deliver nahi hoga.
4. Supabase mein migration 20261226_content_reports_updated_at.sql
   chalao aur send-push function ka naya version deploy karo.
5. Laptop: git pull (main), npm install --legacy-peer-deps,
   npx expo prebuild --platform android (kabhi --clean nahi),
   Android Studio se signed AAB version 24 (2.0.4), keystore alias key0.
6. Play Console par AAB upload, review, publish Varun ki haan par.
7. Phone test: Play se install, notification permission do, app band
   karo, dusre account se message bhejo — notification aana chahiye.

Runtime 2.0.7 rakha hai taaki purane phone ko OTA milta rahe.

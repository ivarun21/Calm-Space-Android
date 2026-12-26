# Closed-app push notifications — setup (26 Dec 2026)

Rasta: direct Firebase FCM V1. Expo push service istemal NAHI
hoti, isliye Expo credentials / naya keystore nahi chahiye.
Play wala existing keystore (alias key0) hi chalega.

Code taiyaar hai: client device ka FCM token save karta hai
(getDevicePushTokenAsync), logout par hatata hai, token badle
to dobara save karta hai. Server send-push Edge Function
FCM V1 se bhejta hai. Saare event approved table ke hisaab se:
message (sab role), booking book/approve/reject/cancel,
community post, announcement (Admin samet, expert wali student
ko nahi), help/SOS/report/naya user (Admin), report karwai
(reporter). Mood 6 aur motivational quotes local hain.
Notification mein message/journal content ya SOS location
kabhi nahi jaata.

Band app par push ke liye ye setup chahiye:
1. Firebase project calm-space-2093f (Spark free), Android app
   com.calmspace.helpdeskapp, google-services.json repo root
   mein + app.json googleServicesFile — HO GAYA.
2. Firebase service account key (adminsdk JSON) Supabase secret
   mein daalo, naam bilkul ye: FCM_SERVICE_ACCOUNT_JSON
   Value = poori JSON file ka content (ek hi secret).
   Supabase dashboard > project jkkpeutduevzuelhlxnk >
   Edge Functions > Secrets > Add secret.
   Ye file repo mein kabhi mat daalo, kisi ko mat bhejo.
3. send-push Edge Function ka naya version deploy karo:
   supabase/functions/send-push/index.ts,
   supabase/functions/send-push/fcm.ts (tickets.ts hat gaya),
   supabase/functions/_shared/guard.ts. Verify JWT ON rakho.
4. Laptop: git pull (main), npm install --legacy-peer-deps,
   npx expo prebuild --platform android (kabhi --clean nahi),
   Android Studio se signed AAB version 24 (2.0.4), alias key0.
5. Play Console par AAB upload, review, publish Varun ki haan par.
6. Phone test: Play se install, notification permission do, app
   band karo, dusre account se message bhejo — notification
   aana chahiye. Purane Expo token wali rows server ignore
   karta hai; nayi app khulte hi FCM token save ho jayega.

Runtime 2.0.7 rakha hai taaki purane phone ko OTA milta rahe.

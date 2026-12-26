# Private data encryption — plan

Messages, journal, gratitude aur booking reason database mein
ciphertext rahenge. Database kholne wala asal text nahi padh
sakega. Mood, help messages aur SOS location visible rahenge.

## Tayyar hai (ui-ux branch)

- `lib/privateDataCrypto.ts` — NaCl box encrypt/decrypt, purana
  plain text padhne ki suvidha ke saath.
- `lib/privateData.ts` — password + email se keypair (PBKDF2),
  dusre phone par wahi login se wahi key, data sync hokar khulta
  hai. Login/signup par unlock + public key publish, password
  change par purana data nayi key se re-encrypt.
- Wiring ho gayi hai: messages (student/expert chat, inbox,
  consultation, API), journal + gratitude sync, booking reason
  (student encrypt, expert/peer/admin/student decrypt display).
  Plain kabhi nahi bheja jata — dusre ki public key na mile to
  send rukta hai. Purana plain padha jata hai aur login/chat par
  encrypt migration chalta hai.
- `supabase/migrations/20261219_private_data_encryption.sql` —
  public_key column + role lock. **Live nahi chalaya gaya.**

## Purana data migration — numbered plan (Varun ki haan ke baad)

1. Migration live chalao (public_key column + role lock).
2. Naya app version release karo jo login par keypair banaye aur
   public key publish kare; journal/gratitude apni key se,
   message receiver ki key se, booking reason expert/peer ki key
   se encrypt karke bheje.
3. Ek version tak purana plain text bhi padho (decrypt plain ko
   waisa hi lautata hai), taaki purane messages/journal dikhte rahen.
4. Har user ke agle login par uska purana journal/gratitude app
   khud encrypt karke dobara save kare (private key sirf uske
   phone par hai, server purana data encrypt nahi kar sakta).
5. Purane messages: dono taraf ke user jab app kholen, unki chat
   ke purane plain messages encrypt karke update hon. Jo user app
   kabhi na khole, uske purane messages plain rahenge — ye seema
   saaf rahegi, jhootha daava nahi hoga.
6. Booking reason ke purane rows: student ke agle login par
   encrypt hon; expert/peer ki public key na ho to plain rahe
   aur agle version mein phir try ho.
7. Web app ko bhi wahi encryption lagao, warna web se bheja gaya
   message plain jayega aur app mein plain dikhega.
8. Password bhool kar reset karne par purana encrypted data nahi
   khulega (key purane password se bani thi). Password yaad hote
   hue change karne par app purana data nayi key se re-encrypt
   kar deta hai.
9. Sab users ke naye version par aane ke baad plain bhejna band
   karo aur check karo ki database mein csenc1. ke bina private
   text bacha to nahi.

## Play Integrity

- Client: `lib/playIntegrity.ts` (@expo/app-integrity).
- Server: `supabase/functions/verify-integrity` scaffold.
- Bacha hai: Google Cloud project number app.json mein, Play
  Console mein project link, service account secret, Edge
  Function deploy. Tab tak token null aata hai, app rukta nahi.

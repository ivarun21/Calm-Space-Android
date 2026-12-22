# Email code setup (Forgot PIN)

Forgot Password ka OTP ab app mein dikhta hai (23 Dec 2026,
Varun ka faisla): security sawal aur email theek hon to OTP
table mein nayi row bankar app mein dikhta hai, iske liye email
sender nahi chahiye. Uske liye sirf
`supabase/migrations/20261223_forgot_password_otp_in_app.sql`
live lagani hai, Varun ki haan se.

Forgot PIN ab bhi email code se chalta hai: security details
match hone par `resetPasswordForEmail` se Supabase recovery
email bhejta hai aur user 6-digit code daalta hai. Code na aane
ki wajah Supabase ki email setting hai, app nahi:

1. **Custom SMTP lagao.** Supabase ka apna email sender sirf
   project team ke email par bhejta hai, student ke Gmail par
   nahi, aur poore project ke liye ghante me sirf 2 email ki
   limit hai. Dashboard -> Authentication -> Emails -> SMTP
   Settings me apna email provider (Resend, Brevo, SES jaisa)
   lagao, From address apne domain ka rakho.
2. **Rate limit badhao.** SMTP lagne ke baad Dashboard ->
   Authentication -> Rate Limits me email limit apni zaroorat
   ke hisaab se badhao (SMTP lagte hi default 30/hour hota hai).
3. **Reset Password template me code rakho.** Dashboard ->
   Authentication -> Emails -> Reset Password template me
   `supabase/email-templates/recovery-otp.html` wala code lagao.
   Default template sirf link bhejta hai, 6-digit code nahi.
4. **Redirect URL allow karo.** Dashboard -> Authentication ->
   URL Configuration -> Redirect URLs me
   `calmspace://reset-password` add karo.

Ye chaaro setting live dashboard ki hain. Varun ki haan ke bina
live par mat badlo.

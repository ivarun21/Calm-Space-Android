-- OTP sirf email par (20 Dec 2026, Varun ka order).
-- Code ab app mein nahi dikhta. Supabase Auth recovery email
-- bhejta hai, 6-digit code usi email mein aata hai, user email
-- app mein dekh kar app mein daalta hai.
-- Purani OTP table wali raah band karo: table ka code dikhane ya
-- usse password badalne wala function koi na chala sake, warna
-- email dekhe bina bhi password badal sakta tha. Table aur rows
-- waise hi rehte hain, sirf chalane ki ijazat band hoti hai.
-- Kram: pehle naya app (email code wala) phone par aaye, phir ye
-- SQL live karo, taaki purana app beech mein na atke.

begin;

revoke all on function public.create_password_reset_otp(text)
  from public, anon, authenticated;
revoke all on function public.reveal_password_reset_otp(text, numeric, date, text)
  from public, anon, authenticated;
revoke all on function public.verify_password_reset_otp(text, text)
  from public, anon, authenticated;
revoke all on function public.reset_password_with_otp(text, text, text)
  from public, anon, authenticated;

commit;

# Calm Space — Initial Source Audit Baseline

Date: 2026-12-13
Repository: `ivarun21/Calm-Space-Android`
Reviewed ref: `refactor/project-structure` at `4ec565ad9163bfa8d7e4cb329352d0f45c4fc36d`
Scope: Static GitHub file/config review only. **Not** a security certification, deployed database audit, successful Android build or proof of live functionality.

## What is verified in GitHub source

| Area | Observed |
| --- | --- |
| Source | 357 tracked files in recursive Git tree; TypeScript/React Native/Expo |
| Current dependencies | Expo `~55.0.28`, Expo Router `~55.0.17`, React Native `0.83.10`, Reanimated `4.2.1` |
| Package scripts | `expo start`, `expo run:android`, `expo lint`, `jest`; legacy `expo build` and `expo publish` scripts need audit |
| Architecture | 9 domain directories: admin, auth, community, expert, legal, mood, public, student, toolkit; 43 feature screen TSX files; 52 `app/` TSX routes |
| Tests | 3 test files: API contracts, security, utils; no execution evidence yet |
| Backend source | 9 Supabase migrations; 3 Edge Functions: `book-session`, `delete-user-auth`, `send-push` |
| Environment | Supabase URL/key read from `EXPO_PUBLIC_*` vars; no live backend credentials or access available here |
| Native | `android/`, `ios/` absent from checked-in tree and ignored in `.gitignore` |
| Android identity | `com.calmspace.helpdeskapp` in `app.json`; verify with original Play listing and signing |
| EAS | development, preview and production profiles in `eas.json` |
| Git branches | `main`, `fix/typescript-baseline`, `refactor/project-structure`; no verified `stable/*` branch currently listed |
| GitHub workflows | No tracked `.github/workflows/` files found |
| Backup | User confirms backup exists; restore and backup tag not independently verified |
| TypeScript | User reports `npx tsc --noEmit` passed following latest Grounding/Gratitude source updates |

## Existing feature inventory from filenames and docs — not runtime-tested

- Auth: Login, Student Signup, Reset Password, role-specific password changes, session/provider.
- Student: Home, Mood, Journal, Messages/Chat, Calm, Emergency/SOS, Support, Settings, Learning, Mood Playlists, Doodle.
- Peer: Peer dashboard, clients, schedule, buddy connections.
- Expert: Home, clients, consultations, chat, emergency, schedule, support, mood playlists, learning, settings.
- Admin: Home, settings, user management and location route.
- Toolkit: Breathing/audio, Focus/Scanner, Grounding, Movement, Mandala, Gratitude.
- Social/community: Buddy Connect, community types and hooks/components.
- Legal: Privacy and Terms screens.

This is a **source inventory**, not proof that every listed feature is accessible or works correctly.

## Initial P0/P1 findings requiring action

| Priority | Finding | Evidence / next validation |
| --- | --- | --- |
| P0 | SecureStore adapter calls `SecureStore.setItemAsync` and `deleteItemAsync` without returning their Promises. Callers cannot await the underlying operation through the adapter. | `src/services/supabase/client.ts`; fix adapter return and test Auth session persistence, refresh and logout |
| P0 | Existing known-bugs document identifies insufficient sender authorization for `send-push`. | `docs/KNOWN_BUGS.md`; review current Edge Function, add server-side identity/scope checks and negative staging tests before deployment |
| P0 | Live RLS, access policies, backups, migration deployment and real backend schema are unknown. | `supabase/migrations/` plus `docs/KNOWN_BUGS.md`; require sanitized staging exports and role-based negative tests |
| P0 | Legacy direct message/mood writes and Expert/Peer booking transitions remain to be reconciled with secure backend boundaries. | `docs/KNOWN_BUGS.md`; test concurrency, idempotency and owner authorization end-to-end |
| P0 | No clean-build verified `android/` Gradle configuration in Git; generated-only native files and build-properties network security path must be checked. | `app.json`, `.gitignore`; run disposable prebuild and clean EAS build |
| P0 | Exact prior deployment/build failure cannot be identified from source alone. | Need actual EAS/Gradle/Play Console error logs, Build ID and distribution target |
| P1 | `package.json` includes legacy `expo build` / `expo publish` commands. | Verify SDK 55/EAS replacements, update scripts/docs only after confirming build pipeline |
| P1 | README clone URL points to an older, different repository; README references migration filenames not present in current Git tree. | `README.md` versus `supabase/migrations/`; document the actual repo and migration preconditions |
| P1 | Only three Jest source test files and no GitHub Actions workflows are tracked. | Add CI, then run full tests and capture logs |
| P1 | `app.json` requests audio, notifications and foreground service permissions; data-safety and consent mapping not yet verified. | Android permission, privacy policy and Google Play compliance audit |
| P1 | No original release signing verification or remote EAS version snapshot in checked-in evidence. | Verify with authorized Play/EAS accounts; never commit private keys |
| P1 | README claims production-grade security and RLS without auditable live proof. | Treat documentation claims as unverified until staging/prod checks are complete |

## Existing improvements — source changes, not runtime certification

- Feature-based source organization, route compatibility stubs and shared toolkit implementations.
- Auth, chat, slot-booking and schedule-save duplicate-action guards.
- Reduced-motion navigation/modals and 8-bubble ambient background with blur cleanup.
- Chat/inbox focus-aware realtime refresh and cleanup.
- Breathing native-driven transforms, sound pause on blur/background, toolkit countdown lifecycle.
- Grounding/Gratitude local-storage guards, modal Android back support.
- Manual TypeScript no-output checks reported by user.

See `MOTION-ROADMAP.md` for detailed checkpoints and remaining device tests.

## Verification / access gates

- User-controlled Supabase project (prefer staging clone): database schema + RLS + Edge Functions + actual migrations.
- User-controlled Android / Play Console and EAS build logs: build failure root cause, signing and version identity.
- Device/emulator: actual screen behavior, audio, notifications, session persistence and performance.
- CI or local environment: `npm ci`, TypeScript, lint, Jest, Expo Doctor, prebuild/Gradle and release AAB checks.

Do **not** infer failures or passes from the absence of these access paths. Keep open items in `MASTER-TODO.md` and only check them off when the relevant evidence exists.

## Follow-up after the baseline

The development branch subsequently changed `src/services/supabase/client.ts` so the SecureStore adapter returns `setItemAsync` and `deleteItemAsync` Promises instead of ignoring them. This corrects the **source-level** asynchronous adapter contract. It does **not** establish that tokens/session refresh, logout, or storage error paths were runtime-tested. Those remain open in the master checklist.

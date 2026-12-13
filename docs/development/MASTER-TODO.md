# Calm Space — Master Audit, Upgrade & Release TODO

**Scope:** Android-first, React Native + Expo SDK 55 + Supabase. **No UI/UX redesign until the user provides the new design.**
**Branch:** `refactor/project-structure`. Do not modify or merge into `main` until approved and release-gated.
**Source of truth:** This checklist is the master tracker. `MOTION-ROADMAP.md` is the detailed animation/interactions sub-tracker.

## Status rules

- `[x]` = completed and evidenced at the stated level (source change, user-reported typecheck, or user-confirmed backup), **not** automatically production-tested.
- `[ ]` = open, including items that have only a partial implementation or have not been independently verified.
- **P0** security/privacy, data integrity, release-blocking. **P1** functionality, reliability, tests. **P2** maintenance/quality.
- Do not claim backend RLS, Android release, signing, Play readiness, or production availability without environment-specific proof.

## Phase 1 — Protect, inventory & audit (P0, START HERE)

### Backup and release baselines
- [x] User confirms complete project backup exists (**user confirmation only; its restore was not independently tested**).
- [x] Development branch exists and changes are isolated from `main`.
- [ ] Verify the backup tag `before-structure-refactor` and backup integrity; tag was not returned by the accessible tag-ref API.
- [ ] Identify a **verified working release commit**; create a separate protected `stable/*` branch only from that proven version (not from an untested refactor).
- [ ] Compare `main`, prior release, development branch and deployed Play build. Preserve original package ID and signing lineage.
- [ ] Record device, OS, app version, EAS build ID and crash/Play Console failure logs to identify the actual prior deployment failure.
- [ ] Test backup restore procedure, not just backup file existence.
- [ ] Protect `main` / stable branch with PR-only changes, CI and reviews when ready.

### Code, feature & dependency inventory
- [x] Initial repository/source tree inventory: Expo/TS app, 43 feature screens, 52 TSX route files, 3 Jest test files, Supabase functions and migrations (see `AUDIT-BASELINE.md`).
- [x] Review current package scripts, Expo SDK and EAS configuration at source level (baseline recorded).
- [x] Review existing known-bugs document and earlier motion/refactor work; link open risks.
- [ ] Complete per-screen React Native audit: routes, forms, async actions, permissions, state, error states, lifecycle and navigation.
- [ ] Build comprehensive feature matrix (role × screen × action × backend table × test case), then actually execute it.
- [ ] Run `npx expo-doctor`, Expo dependency version compatibility checks, `npm ls` and a clean `npm ci` install.
- [ ] Run `npm audit` / trusted advisory scanner; triage findings, including transitive and native packages.
- [ ] Audit unused/duplicate dependencies, legacy shims, licenses, third-party SDKs and native configuration plugins; remove safely in small commits.
- [ ] Verify environmental setup: `.env.example`, documented configuration, safe startup errors and staging/prod isolation.
- [ ] Review asset sizes, bundled fonts, unused media and application startup work.

### Android / iOS release audit
- [x] Source inspection: `app.json` and `eas.json` exist; Android package in config is `com.calmspace.helpdeskapp`.
- [x] Source inspection: `android/` and `ios/` are absent from Git; ignored as Expo-generated directories. No checked-in native Gradle files to audit yet.
- [ ] Run `expo prebuild --no-install` safely in a disposable worktree and inspect generated Gradle, manifest, permissions, ProGuard, network security, Kotlin/JDK, compile/target SDK and native module versions.
- [ ] Verify `expo-build-properties` settings and any network security file reference are reproducible on clean EAS machines.
- [ ] Audit Android package, versionCode, versionName, app links, push notifications, deep links, permissions, icon, splash and accessibility.
- [ ] Check available Android release logs for build failure, CMake, Gradle, AAB signing or Play policy rejection; do not guess the root cause.
- [ ] iOS only if an iOS release is planned: config, Bundle ID, entitlements, privacy manifests, pods, capabilities and Apple signing; otherwise mark not applicable in release matrix.

## Phase 2 — Architecture & code quality (P1)

- [x] Introduced feature-based `src/features/` layout and shared Supabase service/theme/utils modules with compatibility shims.
- [x] Extracted route screen implementations and consolidated duplicated Student/Expert toolkit screens while preserving route entrypoints (source-level work).
- [x] TypeScript `npx tsc --noEmit` last reported no output by user after Step 68 (**manual/user-reported**, not CI).
- [ ] Finish feature-by-feature audit of remaining `app/`, `api/`, `components/`, `hooks/`, `lib/` and `providers/` legacy boundaries.
- [ ] Centralize typed API services, reusable hooks, error mapping and data contracts; keep navigation in Expo Router and URLs stable.
- [ ] Review global session/query state, cache invalidation, background lifecycle and role-based navigation.
- [ ] Remove dead code / unused dependencies only after imports, tests and runtime paths are checked.
- [ ] Add strict lint, import rules, secret scanning, formatting, small PR reviews and reproducible local setup.
- [ ] Centralize safe logging with PII/data redaction; avoid logging mental wellness content and auth tokens.

## Phase 3 — UI/UX (DEFERRED — NOT TO IMPLEMENT NOW)

- [ ] **Await user-supplied designs** before modifying visual design, design tokens, layouts or themes.
- [ ] Later: professional design system, Home dashboards, Login/Signup, Mood, Calendar/Insights, Journal, Toolkit, Breathing, Drawing/Mandala, Community, Buddy Connect, Chat, Support, Booking, SOS, Profile, Settings.
- [ ] Later: light/dark appearance, responsive and low-end screens, visual accessibility, loading/error/empty states, motion polish, consistent feedback.
- [x] Previously implemented non-redesign stability improvements for navigation, animations, modals and async taps; see `MOTION-ROADMAP.md`.
- [ ] Later perform visual QA only against an approved design. **Do not treat this phase as a blocker to backend/security work.**

## Phase 4 — Backend & database (P0/P1)

### Access, schema and migration safety
- [x] Repository contains 9 Supabase SQL migration files and 3 Edge Function entrypoints (static inventory, not deployed verification).
- [ ] Get authorized staging Supabase access / sanitized schema export, then inventory tables, columns, RLS, triggers, functions, enums, indexes, row counts and storage buckets.
- [ ] Reconstruct a reproducible baseline schema; existing migrations alone are not a full clean-install baseline (see `docs/KNOWN_BUGS.md`).
- [ ] Verify migration order, drift, rollback steps, reproducibility, backups, point-in-time restore and staging rollback rehearsal.
- [ ] Audit and add needed indexes/foreign keys/constraints, cautious data backfills and Postgres query performance; no destructive live migrations without verified backup.
- [ ] Verify scheduled jobs, Edge Function environment variables, CORS, error handling, service-role privileges and deployed versions.
- [ ] Implement backup monitoring, restore drills, retention plan and disaster recovery RPO/RTO.

### Domain data flows
- [ ] Profiles/roles: creation, updates, duplicate registration, unique constraints, safe migrations and account deletion.
- [ ] Mood: entries, schedules, history, insights, idempotency, authorization and retention.
- [ ] Private journals and gratitude: owner isolation, encrypted-device considerations, sync/backup policy and deletion.
- [ ] Self-help activities: history, local-only vs cloud data contract, consistency and deletion.
- [ ] Community: posts, comments, reactions, media, moderation, blocking and reporting.
- [ ] Buddy connections: consent, requests, accept/reject, block, authorization and abuse prevention.
- [ ] Messages/conversations: membership, visibility, sender/receiver checks, realtime, delivery retries and deduplication.
- [ ] Expert/Peer profiles: verification, permissions, availability and appointment lifecycle.
- [ ] Booking: atomic slot reservation, conflict handling, idempotency, cancellation/rebooking, timezone, notification and reconciliation.
- [ ] Notifications: delivery, opt-in/out, target authorization, rate limits and stale tokens.
- [ ] SOS resources: accuracy, locality, consent, location handling, emergency availability and safe fallback.

## Phase 5 — Security & mental-wellness privacy (P0, RELEASE BLOCKER)

- [ ] Audit Supabase Auth login, registration, password reset, OTP/email verification, session expiry, token refresh and logout behavior.
- [x] Fix SecureStore adapter source: return write/remove Promises so Supabase can await persistence.
- [ ] Verify SecureStore session refresh/logout persistence and failure handling on Android with Supabase Auth.
- [ ] Verify Android Keystore/iOS Keychain settings, secure local session storage, device lock implications and logout cleanup.
- [ ] Verify TLS/HTTPS, certificate and Android cleartext settings; never use privileged service-role keys in mobile builds.
- [ ] Run role matrix of negative authorization tests for Student, Peer, Expert, Admin and unauthenticated sessions.
- [ ] Verify **live** RLS on every sensitive table and storage bucket, including journal/mood/chat/location/profile data.
- [ ] Audit each Edge Function RPC for server-side caller identity, role, ownership and scope; source-known `send-push` authorization gap is P0.
- [ ] Verify Admin operations require privileged server-side checks (not just hidden client controls).
- [ ] Validate all user input, identifiers, UUIDs, dates, file types/sizes and error messages at trust boundaries.
- [ ] Rate limit login, signup, reset, messages, notifications, booking and upload workflows; add spam/abuse safeguards.
- [ ] Secure file/media upload paths, signed URLs, MIME/content verification, moderation and access revocation.
- [ ] Verify sensitive logs, analytics, crash reports and push payloads do not leak mental-health or authentication data.
- [ ] Audit account/data deletion across Supabase Auth, tables, storage, backups, local AsyncStorage and third parties; test with a real account.
- [ ] Run secret scan and dependency audit on repo and build artifacts; rotate secrets only if exposure is verified.
- [ ] Review replay/race/duplicate submission protection at the **server**; client-side guards are not enough.
- [ ] Review misuse/threat model for mental wellness privacy, SOS, abuse, impersonation and crisis handling.

## Phase 6 — Existing feature reliability (P1)

- [ ] Student: daily mood check-in, calendar, insights, private journal, gratitude and history.
- [ ] Toolkit: breathing (visuals/audio), grounding, focus/scanner, movement, drawing, Mandala and local save/restore.
- [ ] Student: Calm Space AI assistant, mood-based playlists, learning/resources and professional support.
- [ ] Social: community feed/comments/reactions, buddy requests, peer tools and secure conversations.
- [ ] Professional: verified Expert/Peer profile, consultations, bookings, cancellation, availability, schedule and notifications.
- [ ] SOS: emergency contacts/resources, permission handling, location-sharing consent, escalation and offline fallback; emergency action must remain immediate.
- [ ] Admin: dashboard, management, roles, moderation, settings and audit trail.
- [ ] All roles: Profile, Settings, password changes, reset, logout, account deletion and privacy/terms routes.
- [ ] Validate every action across success, error, no-network, expired token, retries and double-taps.
- [x] Previous source fixes: auth form locks, chat send guard, booking client lock, schedule mutation guard, toolkit local save guard and mood submission guard.
- [ ] Verify previous fixes on real Android devices with actual backend data.

## Phase 7 — Performance, offline reliability & battery (P1)

- [x] Earlier source changes: fewer ambient bubbles, focus-aware animation cancellation, native-driven breathing transforms, focus-aware chat polling and toolkit timer cleanup.
- [ ] Benchmark cold/warm startup, frame rate, memory, ANRs and battery on low-end Android phones.
- [ ] Audit and optimize unnecessary re-renders, oversized images/cache, JS thread work, large FlatLists and pagination.
- [ ] Reduce network calls, use bounded polling/realtime reconnect, query caching and appropriate retry/backoff.
- [ ] Fix leaks from timers, subscriptions, audio/video, listeners, in-flight requests and navigation.
- [ ] Define offline/poor-network behavior by screen (drafts, save queue, retry feedback, SOS fallback) without silently losing sensitive user content.
- [ ] Measure impact on a release-like build, not only Expo dev mode.
- [ ] Check accessibility nonvisual behavior: screen reader labeling, input order, large text, contrast and reduced motion (visual restyling deferred).

## Phase 8 — Testing, CI & verification (P0/P1)

- [x] Source contains 3 Jest test files; test existence does **not** mean they passed.
- [ ] Make clean install + `npx tsc --noEmit` + `npm run lint` + `npm test -- --runInBand` reproducible and capture actual outputs.
- [ ] Expand unit tests for utilities, error handling, auth adapter, booking/idempotency and toolkit state.
- [ ] Integration tests for auth, role rules, bookings, notifications, storage, profile, mood, journal and chat.
- [ ] E2E/UI tests for navigation, back/deep link, signup/login/logout, all role dashboards and recovery after app restart.
- [ ] Negative RLS/API tests for unauthorized journal, mood, chat, role/admin and notification access using staging JWTs.
- [ ] Test concurrent slot bookings, conflicting updates, duplicate messages, retries and push delivery with real staging backend.
- [ ] Android emulator + physical device, multiple Android API levels, rotation, dark mode, low memory, accessibility and background/foreground.
- [ ] Crash/ANR tests, performance profiling and regression suite; iOS only if in supported release scope.
- [ ] Maintain test evidence (device/build/date/pass/fail) and explicit blockers before signing off.
- [ ] Add GitHub Actions PR checks: typecheck, lint, Jest, lockfile reproducibility and secrets/dependency scanning.
- [ ] Add optional secure EAS preview/release build workflow with manual production approval and failure notifications.
- [ ] Require CI/review/rollback plan prior to protected-branch release merge.

## Phase 9 — Privacy, compliance & support (P0/P1)

- [x] Privacy Policy document and in-app legal screen exist at source level; **accuracy/compliance not verified**.
- [ ] Verify Privacy Policy/Terms accurately describe actual personal data, mental-wellness content, AI use, sharing, storage, retention and deletion.
- [ ] Ensure account deletion/data deletion UI works end-to-end, with deletion confirmation and evidence.
- [ ] Audit runtime Android permission requests, minimization, foreground/background location and consent.
- [ ] Complete Google Play Data Safety, sensitive data/health declarations, third-party SDK inventory and consent evidence.
- [ ] Verify SOS emergency resources, local contact numbers and limits; avoid implying app is an emergency service.
- [ ] Define child/age requirements (if relevant), user safety guidelines, report/block/moderation and incident response.
- [ ] Publish support contact, privacy link and data deletion URL; verify accuracy before store publication.

## Phase 10 — Android deployment, release & rollback (P0)

- [x] Android package identifier present in source config: `com.calmspace.helpdeskapp` (**do not change casually**).
- [x] EAS development, preview and production profiles exist in `eas.json` (configuration present only).
- [ ] Verify Google Play listing package identity and **original signing/upload key** ownership off GitHub; never rotate or commit keys accidentally.
- [ ] Confirm EAS project/owner/account, update channels/runtime policy, staging/prod env vars, production URLs and correct secret scopes.
- [ ] Determine exact previous build/deployment failure from logs, resolve and reproduce on clean machine/build workers.
- [ ] Correct stale build/publish instructions if needed (`expo build` / `expo publish` scripts require review for SDK 55).
- [ ] Verify Gradle/JDK, SDK versions, native plugins, release ProGuard/R8, Android permissions and Play requirements.
- [ ] Set correct versionName/versionCode; `appVersionSource: remote` requires checking EAS remote versions before incrementing.
- [ ] Generate signed AAB using approved EAS credentials, verify signature and matching original package identity.
- [ ] Test signed release/internal testing track on real Android, including auth, deep links, notifications, Supabase, audio, booking and SOS.
- [ ] Verify Play policy/privacy details, support links, listings/screenshots after later UI work and target SDK deadlines.
- [ ] Staged rollout, monitoring thresholds, halt/rollback plan and versioned release notes.

## Phase 11 — Monitoring, automation & maintenance (P1)

- [ ] Choose and configure Sentry/Crashlytics with PII-safe crash and ANR reporting plus environment/release tags.
- [ ] Add backend uptime/function/DB latency/error alerts and delivery monitoring for notifications and booking.
- [ ] Instrument non-sensitive startup, frame rate, API retry, network and battery diagnostics with opt-in/consent as needed.
- [ ] Track release bugs/issues, severity, owner, reproduction steps and regression status.
- [ ] Automate dependency advisories, staged updates, license review, backups and DB restore reminders.
- [ ] Automate PR lint/test/security checks, build failure notifications and artifact retention.
- [ ] Write operational runbooks: production incident, data breach, lost credentials, failed deploy and emergency rollback.

## Additional must-have checks (added to the original list)

- [ ] **P0** Mental wellness abuse/safety review: crisis wording, moderation, reporting, threats, block/mute and escalation.
- [ ] **P0** Data inventory + retention/deletion matrix by category (mood, journal, messages, location, notifications, media, backups, analytics).
- [ ] **P0** Reproducible native configuration and clean prebuild (native files not tracked).
- [ ] **P0** Restore drill + signing-key continuity + staging environment parity.
- [ ] **P1** Offline/reconnect and account-switch data isolation; avoid leaking cached data between users.
- [ ] **P1** Background task/audio/notification lifecycle and permission-denied regressions.
- [ ] **P1** Release evidence log, traceability of fixes and explicit go/no-go checklist.

## Recommended implementation order (not the original visual-first order)

1. **Audit + backup validation** — current phase; record facts and unknowns.
2. **Security/data-integrity P0 work** — role/RLS, SecureStore, privileged functions, migrations, booking, private data.
3. **Architecture completion + existing-feature fixes** — preserve routes; no visual redesign.
4. **Backend correctness + safe migrations**, including staging verification and backups.
5. **Performance/offline reliability + tests/CI** — on actual devices.
6. **Android clean build + signed internal release validation**, privacy/legal/monitoring.
7. **UI/UX redesign only after user provides new design**, then visual regression and final Play Store materials.
8. **Controlled production rollout** only after both technical and policy release gates are satisfied.

**Next specific work:** triage P0 code findings in `AUDIT-BASELINE.md`, fix secure session-storage adapter semantics in a small commit, verify Supabase Edge Function authorization, audit native prebuild reproducibility, and run real Android/CI tests. A passing TypeScript check is not a production release gate.

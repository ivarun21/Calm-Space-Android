# Calm Space — Motion, Responsiveness & Functionality Roadmap

> **Master project checklist:** [MASTER-TODO.md](./MASTER-TODO.md). This file tracks only motion, interaction and related runtime verification. UI/UX visual redesign is deferred until a new user-approved design is available.

Branch: `refactor/project-structure`. Do not merge into `main` until runtime verification.

## Goals

Create calm, consistent navigation with responsive controls and minimal stutter.
Prioritize safe mental-wellness interactions, accessibility, and stable Android behavior.
No new animation dependency is required: the app already uses Expo Router and
React Native Reanimated 4.

## Section A — Navigation foundation (in progress)

- [x] Audit root, Admin, and Expert native-stack layouts and route groups.
- [x] Configure consistent native-stack transitions across the three stacks.
- [x] Prefer no motion when the OS requests reduced motion.
- [ ] Verify login to Student/Expert/Admin and stack back navigation on Android.
- [ ] Verify direct URLs/deep links and login/logout replacements.

## Section B — Button response and duplicate-action prevention

- [x] Audit login and registration press handlers; other flows remain pending.
- [x] Guard concurrent login, password reset and registration requests.
- [x] Disable relevant auth controls while pending; show login spinner and registration status.
- [x] Prevent rapid double-send in Student Chat.
- [x] Guard concurrent booking calls for the same slot in useStudentBooking.
- [x] Prevent duplicate slot creation/deletion requests in Student Peer and Expert calendars.
- [ ] Audit SOS handlers for repeated actions.
- [ ] Standardize async loading/success/error feedback across remaining screens.
- [ ] Preserve immediate access to emergency features: do not add delay.

## Section C — Home animations and rendering performance

- [x] Reduce continuously animated background bubbles from 14 to 8 deterministic instances.
- [x] Cancel animated loops on screen blur/unmount; omit motion for reduced-motion users.
- [x] Keep ambient bubble motion on Reanimated UI-thread transform values, with memoized bubble children.
- [x] Stabilize Student home tab configuration based on role rather than whole profile object.
- [ ] Profile other home dashboard rerenders on Android.

## Section D — Modals and micro-interactions

- [x] Use subtle fade (or no motion when requested) for Toolkit and Mood Check-In modals.
- [x] Permission Rationale now follows reduced-motion and supports responsive width.
- [ ] Review other remaining modal entrances.
- [x] Use dedicated backdrop close targets for Toolkit and Mood Check-In; keep native back close.
- [x] Add scrollable mood content and responsive padding for smaller screens.
- [ ] Verify small-screen and keyboard behavior on Android.
- [ ] Keep animations subtle; never animate sensitive content distractingly.
- [x] Use absolute Student toolkit URLs and guard rapid repeated toolkit navigation.
- [x] Prevent overlapping Mood Check-In submissions; keep Expert modal open on failed save.
- [ ] Test toolkit opens and mood submission in Android; audit remaining modal actions.

## Section E — Chat, lists and toolkit screens

- [x] Audit Chat/Messages virtualization, refresh intervals and realtime lifecycle.
- [x] Poll Chat/Messages only when focused; remove duplicate initial loads and clean up chat realtime channel on blur.
- [x] Guard four schedule write actions per role against simultaneous taps; preserve local-date formatting.
- [ ] Audit schedule fetch lifecycle and loading states on Android.
- [x] Focus, Movement and Gratitude countdowns pause on screen blur; Focus warning pulse no longer restarts every second.
- [x] Shift Breathing ball movements to native-driven transforms and pause audio/animation on route blur.
- [x] Grounding Save actions guard rapid taps and display errors without clearing drafts; Android Back closes all four modals.
- [x] Gratitude shows saved state only after local storage succeeds; duplicate saves blocked.
- [ ] Verify Grounding/Gratitude storage behavior and Breathing audio on Android.
- [ ] Test navigation when rapidly switching screens and returning back.

## Section F — Functional regression checklist

- [ ] Student: login, register, home, mood, journal, toolkit, message, SOS.
- [ ] Expert: home, clients, consultation, schedule, support.
- [ ] Admin: dashboard, user/community management, settings.
- [ ] Profile edit, logout, password reset, privacy/terms navigation.
- [ ] Check no duplicate writes, no stuck spinners, usable error messages.

## Section G — Verification and release gate

- [ ] After each small GitHub commit: `npx tsc --noEmit`.
- [ ] Run lint and available Jest tests, record pre-existing failures.
- [ ] Android emulator smoke test all routes and back navigation.
- [ ] Compare animation feel and frame drops in a release-like build.
- [ ] Validate reduced-motion system setting and Android hardware back.
- [ ] Backend tests require access to the original Supabase project:
      verify RLS, Auth, Edge Functions, role permissions and data writes separately.
- [ ] Build and verify a signed Play Store AAB only after the above.

## Scope control

Move in small, reversible commits on the development branch only.
No new Supabase project or secrets, no release credentials committed,
no dependency upgrade and no forced audit fixes.

## Current findings

* `app/_layout.tsx`, `app/admin/_layout.tsx`, and `app/expert/_layout.tsx`
  previously used default native-stack animation options.
* `src/components/AnimatedBackground.tsx` runs 14 infinitely animated bubbles;
  cancellation/reduced-motion handling needs its own review.
* `components/student/ToolkitModal.tsx` and `MoodCheckInModal.tsx`
  use React Native's `animationType="slide"`; they need interaction review.
* Backend credentials are unavailable locally; do not claim end-to-end
  functionality from TypeScript compilation alone.

## Section C implementation note

The Student and Expert home screens both use `AnimatedBackground`. Its ambient bubble count is now 8 (previously 14), with fixed positions/timings. `useFocusEffect` mounts moving bubbles only while the route is focused, and `cancelAnimation` cleans up their infinite loops. `useReducedMotion` disables ambient motion when the system setting was active at app startup. Visual smoothness and device performance still require Android testing; these source changes do not prove measured FPS improvements.

## Section E — Chat / Messages lifecycle update

Both Chat and the Messages inbox now refresh on focus, poll only while focused, and clear polling timers when blurred. Their realtime channel subscriptions also close on blur to avoid background network work; Chat now calls the cleanup returned by `setupRealtimeSubscription()`. Existing FlatList windowing is retained. Realtime subscription delivery, message ordering, scrolling and Android performance still need live-device and Supabase tests.

## Section E — Scheduling interaction update

Peer and Expert calendars now lock all four confirmed slot mutations (add custom, add defaults, delete one, delete all) with an immediate ref-based guard and release in `finally`. The Expert delete-all action also uses the existing local-date formatter instead of `toISOString()` to avoid deleting the wrong day in some timezones. This only blocks concurrent requests in the current component; server-side uniqueness, access controls and scheduling conflicts still need backend verification.

## Section E — Toolkit timer behavior

Focus Scanner, Shake It Out, and Three-Minute Gratitude keep their remaining countdown state when navigating away, pause timers during route blur, and resume when focused. Focus's final-seconds pulse now runs continuously during the warning phase instead of restarting after every second. More complex Breathing animations and audio handling still need review. Timers intentionally pause rather than count elapsed background time; Android lifecycle needs a device check.

## Section E — Breathing animation and audio lifecycle

Box guide scaling and triangle/star ball movements now use native-driven transforms. Exercise animation/timers stop on route blur and resume when focused. Removed delayed start/stop callbacks that could restart after leaving the screen. Soundtracks are paused when leaving the route or app becomes inactive; `useAudioPlayer` manages the player lifecycle. This has not yet been runtime-tested on Android. Confirm smoothness, resume behavior, audio playback, and background handling during smoke testing.

## Section E — Grounding and Gratitude persistence

Grounding 5-4-3-2-1 and Describe Your World have synchronous in-flight guards so rapid taps cannot create concurrent local saves. Save buttons show pending state, errors preserve unfinished answers, and all four Grounding modals support Android hardware back. Native modal entrances respect reduced motion. Gratitude now marks entries saved only after AsyncStorage resolves, reports storage failure and keeps text available for retry; the delayed navigation is canceled when the route blurs. Local persistence and hardware-back behavior must be verified on Android.

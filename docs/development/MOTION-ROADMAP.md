# Calm Space — Motion, Responsiveness & Functionality Roadmap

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
- [ ] Audit schedule slot creation/deletion and SOS handlers for duplicate actions.
- [ ] Standardize async loading/success/error feedback across remaining screens.
- [ ] Preserve immediate access to emergency features: do not add delay.

## Section C — Home animations and rendering performance

- [ ] Reduce the 14 continuously repeating background bubbles if needed.
- [ ] Cancel or pause animations on screen blur/unmount and low-motion settings.
- [ ] Prefer UI-thread transforms/opacity over costly layout animations.
- [ ] Avoid unnecessary rerenders in the Student and Expert home dashboards.

## Section D — Modals and micro-interactions

- [ ] Standardize Toolkit, Mood Check-In, and permission modal entrances.
- [ ] Audit overlays, Android back press, keyboard, and tapping outside.
- [ ] Keep animations subtle; never animate sensitive content distractingly.
- [ ] Ensure all modal actions actually work and handle failure safely.

## Section E — Chat, lists and toolkit screens

- [ ] Audit Chat/Messages screen performance and list virtualization.
- [ ] Audit booking/schedule refresh and loading states.
- [ ] Audit audio/focus/grounding screens for cleanup and lifecycle bugs.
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

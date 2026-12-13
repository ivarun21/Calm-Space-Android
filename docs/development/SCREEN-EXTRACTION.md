# Route Screen Extraction - Batch 1

The public URL structure in `app/` remains the source of truth for navigation.
This batch moved **10** large route component implementations into
`src/features/{student,expert,admin}/screens/`:

| Route entry | Implementation |
| --- | --- |
| `app/student/(community)/buddy-connect.tsx` | `src/features/student/screens/BuddyConnectScreen.tsx` |
| `app/student/(sessions)/peer-schedule.tsx` | `src/features/student/screens/PeerScheduleScreen.tsx` |
| `app/student/(wellbeing)/doodle.tsx` | `src/features/student/screens/DoodleScreen.tsx` |
| `app/student/(wellbeing)/journal.tsx` | `src/features/student/screens/JournalScreen.tsx` |
| `app/student/(settings)/student-setting.tsx` | `src/features/student/screens/StudentSettingsScreen.tsx` |
| `app/expert/(consultations)/consultation.tsx` | `src/features/expert/screens/ConsultationScreen.tsx` |
| `app/expert/(consultations)/expert-client.tsx` | `src/features/expert/screens/ExpertClientsScreen.tsx` |
| `app/expert/(settings)/expert-setting.tsx` | `src/features/expert/screens/ExpertSettingsScreen.tsx` |
| `app/admin/(settings)/admin-setting.tsx` | `src/features/admin/screens/AdminSettingsScreen.tsx` |
| `app/admin/(dashboard)/admin-home.tsx` | `src/features/admin/screens/AdminHomeScreen.tsx` |

Each route file retains its original path and now re-exports the default
screen component. This avoids changes to Expo Router navigation, but does
**not** itself split monolithic screens into smaller hooks or service modules.

## Next extraction stages

* Move reusable API calls and authorization-aware data operations into
  `src/services/` or feature-specific services.
* Move local stateful logic into focused `src/features/*/hooks/`.
* Move presentation sections into `src/features/*/components/`.
* Make screens compose hooks and components, without changing user-facing
  behavior or exposing sensitive information.

## Checks

```powershell
git pull --ff-only origin refactor/project-structure
npx tsc --noEmit
```

Then manually verify login, Student community and journal, Expert client
consultation, Admin dashboard/settings, deep links, and Android navigation
before merging into `main`. Supabase credentials and database access have
not been modified or verified here.

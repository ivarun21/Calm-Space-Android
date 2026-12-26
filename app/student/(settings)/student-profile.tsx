import StudentSetting from '@/src/features/student/screens/StudentSettingsScreen';

// Profile apni alag screen hai: Settings ke andar view swap
// karne se purani Settings cards Profile par overlap hoti thi.
export default function StudentProfile() {
  return <StudentSetting initialView="profile" />;
}

import StudentSetting from '@/src/features/student/screens/StudentSettingsScreen';

// Edit Profile apni alag screen hai, Profile ke andar view
// swap nahi hota, isliye purana content overlap nahi karta.
export default function StudentProfileEdit() {
  return <StudentSetting initialView="edit" />;
}

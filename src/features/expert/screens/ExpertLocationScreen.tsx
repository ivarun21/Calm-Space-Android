import { AdminLocationContent } from '@/src/features/admin/screens/AdminLocationScreen';

// Expert Support mein Admin wali hi Student Locations screen/UI:
// SOS shared location, Open Maps, Mark Inactive aur Delete.
export default function ExpertLocationScreen() {
  return <AdminLocationContent viewerRole="EXPERT" />;
}

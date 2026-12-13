import { Stack } from 'expo-router';

// Screen paths are organized by route groups. The stack discovers them automatically.
export default function AdminLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}

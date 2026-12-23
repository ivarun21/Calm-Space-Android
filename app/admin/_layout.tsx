import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

// Screen paths are organized by route groups. The stack discovers them automatically.
export default function AdminLayout() {
  const reducedMotion = useReducedMotion();
  return (
    <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'slide_from_right', animationDuration: 170, freezeOnBlur: true }}>
      {/* Tab screens turant aur saaf badalti hain, koi
          cross-fade nahi, warna purani screen ghuli dikhti hai. */}
      <Stack.Screen name="(dashboard)/admin-home" options={{ animation: 'none' }} />
      <Stack.Screen name="(messages)/message" options={{ animation: 'none' }} />
      <Stack.Screen name="(settings)/admin-setting" options={{ animation: 'none' }} />
      <Stack.Screen name="(settings)/location" options={{ animation: 'none' }} />
    </Stack>
  );
}

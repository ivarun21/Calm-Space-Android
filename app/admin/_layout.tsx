import { Stack } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';

// Screen paths are organized by route groups. The stack discovers them automatically.
export default function AdminLayout() {
  const reducedMotion = useReducedMotion();
  return (
    <Stack screenOptions={{ headerShown: false, animation: reducedMotion ? 'none' : 'slide_from_right' }}>
      {/* Tab screens cross-fade so the fixed glass tab bar stays
          in one place and only the page behind it changes. */}
      <Stack.Screen name="(dashboard)/admin-home" options={{ animation: 'fade', animationDuration: 180 }} />
      <Stack.Screen name="(messages)/message" options={{ animation: 'fade', animationDuration: 180 }} />
      <Stack.Screen name="(settings)/admin-setting" options={{ animation: 'fade', animationDuration: 180 }} />
      <Stack.Screen name="(settings)/location" options={{ animation: 'fade', animationDuration: 180 }} />
    </Stack>
  );
}

import { Stack } from 'expo-router';
import { MOTION } from '@/lib/motion';

// Screen paths are organized by route groups. The stack discovers them automatically.
export default function ExpertLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', animationDuration: MOTION.screenMs }}>
      {/* Tab screens turant aur saaf badalti hain, koi
          cross-fade nahi, warna purani screen ghuli dikhti hai. */}
      <Stack.Screen name="(home)/expert-home" options={{ animation: 'none' }} />
      <Stack.Screen name="(settings)/expert-setting" options={{ animation: 'none' }} />
      <Stack.Screen name="(support)/emergency" options={{ animation: 'none' }} />
    </Stack>
  );
}

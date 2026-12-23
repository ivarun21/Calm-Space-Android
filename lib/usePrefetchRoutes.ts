import { useEffect } from 'react';
import { InteractionManager } from 'react-native';
import { useRouter } from 'expo-router';

/**
 * Tab/button wali screen pehle se peeche taiyaar rakho, taaki
 * dabate hi khul jaye, usi time banna shuru na ho. Kaam
 * interactions khatm hone ke baad chalta hai, isliye jo screen
 * saamne hai woh kabhi nahi atakti.
 */
export function usePrefetchRoutes(routes: string[]) {
  const router = useRouter();
  const key = routes.join('|');

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      key.split('|').forEach((route) => {
        if (route) router.prefetch(route as never);
      });
    });
    return () => task.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

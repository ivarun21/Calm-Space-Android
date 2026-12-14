import { useEffect } from 'react';
import * as ScreenCapture from 'expo-screen-capture';
import { logger } from '@/lib/logger';

// Blocks screenshots on sensitive screens (journal, private chat).
// Development builds stay unblocked for testing.
export function useScreenCaptureProtection(screenKey: string) {
  useEffect(() => {
    if (__DEV__) return;
    let active = true;
    ScreenCapture.preventScreenCaptureAsync(screenKey).catch(() => {
      logger.warn('Screen capture protection unavailable');
    });
    return () => {
      if (!active) return;
      active = false;
      ScreenCapture.allowScreenCaptureAsync(screenKey).catch(() => {
        logger.warn('Screen capture protection release unavailable');
      });
    };
  }, [screenKey]);
}

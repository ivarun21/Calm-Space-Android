import { useEffect } from 'react';
import * as ScreenCapture from 'expo-screen-capture';
import { logger } from '@/lib/logger';

/**
 * Blocks screenshots / screen recording while a sensitive screen
 * (journal, private chat) is mounted — Android FLAG_SECURE, iOS
 * capture protection. Development builds stay unblocked so Varun can
 * still test and capture bug reports. Applied per-screen only, so
 * doodle/mandala image sharing keeps working elsewhere.
 */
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

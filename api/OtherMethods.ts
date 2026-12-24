import { logger } from "@/lib/logger";
import { signOutCurrentSession } from "@/lib/sessionLogout";
import { router } from "expo-router";
import Toast from "react-native-toast-message";

let logoutRunning = false;

export const handleLogout = async () => {
  // Do baar dabane par dusra logout shuru nahi hoga.
  if (logoutRunning) return;
  logoutRunning = true;
  try {
    await signOutCurrentSession();
    logger.info("User logged out");
    router.replace("/");
    Toast.show({
      type: 'success',
      text1: 'Log out successful',
      position: 'bottom',
      visibilityTime: 2500,
    });
  } catch {
    // Do not navigate to login if the authenticated session is still active.
    logger.warn('Logout failed');
    Toast.show({
      type: 'error',
      text1: 'Could not log out. Please try again.',
      position: 'bottom',
      visibilityTime: 2000
    });
  } finally {
    logoutRunning = false;
  }
};

export const formatDateToLocalString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};


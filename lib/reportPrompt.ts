/**
 * Shared report flow UI (Varun Kumar): reason picker via the app's
 * existing Alert pattern, then submitReport. Used by community and
 * chat so the wording stays identical everywhere.
 */
import { Alert } from 'react-native';
import {
  REPORT_REASONS,
  submitReport,
  type ReportInput,
} from '@/lib/userSafety';

export function promptReport(input: Omit<ReportInput, 'reason'>, onDone?: () => void): void {
  Alert.alert(
    'Report',
    'Why are you reporting this? Our team will review it. The other user will not be told who reported them.',
    [
      ...REPORT_REASONS.map((reason) => ({
        text: reason,
        onPress: () => {
          void (async () => {
            const ok = await submitReport({ ...input, reason });
            Alert.alert(
              ok ? 'Report submitted' : 'Report not sent',
              ok
                ? 'Thank you. Our team will review this content.'
                : 'Could not send the report. Please check your connection and try again.',
            );
            if (ok) onDone?.();
          })();
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ],
  );
}

export function promptBlock(
  displayName: string,
  onConfirm: () => void,
): void {
  Alert.alert(
    'Block user',
    `Block ${displayName}? You will no longer see their posts, comments or messages. You can unblock them later from the same menu.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: onConfirm },
    ],
  );
}

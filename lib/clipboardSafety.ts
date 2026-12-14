// Clipboard safety: copied journal text is cleared after a short window,
// only if the clipboard still holds exactly what we put there.

export interface ClipboardAdapter {
  getStringAsync: () => Promise<string>;
  setStringAsync: (text: string) => Promise<boolean>;
}

export const CLIPBOARD_CLEAR_DELAY_MS = 60_000;

export function scheduleClipboardClear(
  clipboard: ClipboardAdapter,
  copiedText: string,
  delayMs: number = CLIPBOARD_CLEAR_DELAY_MS,
): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    void (async () => {
      try {
        const current = await clipboard.getStringAsync();
        if (current === copiedText) {
          await clipboard.setStringAsync('');
        }
      } catch {
        // Best effort only; never surface clipboard errors to the user.
      }
    })();
  }, delayMs);
}

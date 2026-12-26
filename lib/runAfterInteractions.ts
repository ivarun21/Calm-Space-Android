// InteractionManager was removed in React Native 0.88. requestIdleCallback
// is its replacement: run the work once the current interactions settle,
// with a timeout so it still runs on a busy screen.
export function runAfterInteractions(callback: () => void): { cancel: () => void } {
  const idle = (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  if (typeof idle === 'function') {
    const handle = (idle as (cb: () => void, opts?: { timeout: number }) => number)(callback, {
      timeout: 1000,
    });
    return {
      cancel: () => {
        const cancelIdle = (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;
        if (typeof cancelIdle === 'function') {
          (cancelIdle as (h: number) => void)(handle);
        }
      },
    };
  }
  const timer = setTimeout(callback, 0);
  return { cancel: () => clearTimeout(timer) };
}

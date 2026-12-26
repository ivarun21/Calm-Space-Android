import { runAfterInteractions } from '../lib/runAfterInteractions';

describe('runAfterInteractions', () => {
  const originalIdle = (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  const originalCancel = (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback;

  afterEach(() => {
    (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback = originalIdle;
    (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback = originalCancel;
    jest.useRealTimers();
  });

  it('runs through requestIdleCallback with a timeout and cancels by handle', () => {
    const idle = jest.fn(() => 42);
    const cancelIdle = jest.fn();
    (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback = idle;
    (globalThis as { cancelIdleCallback?: unknown }).cancelIdleCallback = cancelIdle;

    const callback = jest.fn();
    const task = runAfterInteractions(callback);
    expect(idle).toHaveBeenCalledWith(callback, { timeout: 1000 });
    task.cancel();
    expect(cancelIdle).toHaveBeenCalledWith(42);
  });

  it('falls back to a timer when requestIdleCallback is missing', () => {
    jest.useFakeTimers();
    (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback = undefined;

    const callback = jest.fn();
    runAfterInteractions(callback);
    jest.runAllTimers();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('cancel stops the fallback timer', () => {
    jest.useFakeTimers();
    (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback = undefined;

    const callback = jest.fn();
    runAfterInteractions(callback).cancel();
    jest.runAllTimers();
    expect(callback).not.toHaveBeenCalled();
  });
});

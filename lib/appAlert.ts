// Calm in-app dialogs. Same call shape as the platform alert so every
// screen keeps working, but the popup itself is our own soft purple
// design (see AppAlertHost) instead of the Android system dialog.

export type AppAlertButton = {
  text?: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
};

export type AppAlertRequest = {
  id: number;
  title: string;
  message?: string;
  buttons: AppAlertButton[];
};

type Listener = (request: AppAlertRequest) => void;

let listener: Listener | null = null;
let nextId = 1;
const queue: AppAlertRequest[] = [];

export function subscribeAppAlert(fn: Listener): () => void {
  listener = fn;
  while (queue.length > 0) {
    const pending = queue.shift();
    if (pending) fn(pending);
  }
  return () => {
    if (listener === fn) listener = null;
  };
}

function show(title: string, message?: string, buttons?: AppAlertButton[]) {
  const request: AppAlertRequest = {
    id: nextId++,
    title: title ?? '',
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
  };
  if (listener) listener(request);
  else queue.push(request);
}

export const Alert = { alert: show };
export default Alert;

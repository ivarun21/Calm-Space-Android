// Bheja ja raha / fail hua message screen par hi rehta hai
// (Varun, 26 Dec 2026): fail par bubble gayab nahi hota, usi
// bubble par "Not sent. Tap to retry" aata hai aur retry usi
// message id se jaata hai, isliye duplicate kabhi nahi banta
// aur likha hua text (draft) bhi nahi khota. Ye nishan sirf
// phone par hai, database mein kabhi nahi jaata.

export type ChatSendState = 'sending' | 'failed';

export interface SendStateMessage {
  id: string;
  send_state?: ChatSendState;
}

/** Ek message ka send nishan badlo; null matlab pakka bhej diya. */
export function applySendState<T extends SendStateMessage>(
  messages: readonly T[],
  id: string,
  state: ChatSendState | null,
): T[] {
  return messages.map((message) => {
    if (message.id !== id) return message;
    if (state === null) {
      if (!message.send_state) return message;
      const { send_state: _dropped, ...rest } = message;
      return rest as T;
    }
    return message.send_state === state
      ? message
      : { ...message, send_state: state };
  });
}

export function isFailedMessage(
  message: SendStateMessage | null | undefined,
): boolean {
  return message?.send_state === 'failed';
}

/**
 * Cache mein fail hua message "failed" nishan ke saath hi
 * rakho. Bheja ja raha message app band hone par asal mein
 * gaya tha ya nahi, pakka nahi: woh bhi failed bankar wapas
 * aaye aur retry usi id se jaaye — server par pehle se ho
 * to duplicate nahi banta, wahi row pakki ho jaati hai.
 */
export function cachedSendState(
  message: SendStateMessage,
): ChatSendState | undefined {
  return message.send_state ? 'failed' : undefined;
}

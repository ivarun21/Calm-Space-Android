import AsyncStorage from '@react-native-async-storage/async-storage';

// Offline mood queue: internet na ho to mood check-in phone par
// save rehta hai, internet wapas aate hi server par chala jata
// hai. Ek slot ki ek hi entry rehti hai, duplicate nahi banta
// (Varun, 22 Dec 2026).

export interface QueuedMood {
  emoji: string;
  label: string;
  entryDate: string;
  entryTime: string;
  scheduledLabel: string;
  scheduleKey: string;
  notes: string | null;
  userType: string;
}

const keyFor = (userId: string) => `offline-mood-queue:${userId}`;

export async function readQueuedMoods(userId: string): Promise<QueuedMood[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueuedMoods(userId: string, queue: QueuedMood[]): Promise<void> {
  try {
    if (queue.length) await AsyncStorage.setItem(keyFor(userId), JSON.stringify(queue));
    else await AsyncStorage.removeItem(keyFor(userId));
  } catch {
    // Phone storage fail ho to bhi app nahi rukna chahiye.
  }
}

export async function queueMood(userId: string, mood: QueuedMood): Promise<void> {
  const queue = await readQueuedMoods(userId);
  // Wahi din + wahi slot dobara aaye to purani wali badal do.
  const slotId = `${mood.entryDate}:${mood.scheduleKey || 'unscheduled'}`;
  const next = queue.filter(
    (item) => `${item.entryDate}:${item.scheduleKey || 'unscheduled'}` !== slotId,
  );
  next.push(mood);
  await writeQueuedMoods(userId, next);
}

let flushing = false;

// Sender true bole to entry queue se hat jati hai. Ek bhi fail ho
// to baaki wahi ruk jati hain, agli baar phir try hoga.
export async function flushQueuedMoods(
  userId: string,
  send: (mood: QueuedMood) => Promise<boolean>,
): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const queue = await readQueuedMoods(userId);
    const remaining: QueuedMood[] = [];
    for (const mood of queue) {
      if (remaining.length) { remaining.push(mood); continue; }
      const ok = await send(mood).catch(() => false);
      if (ok) sent += 1;
      else remaining.push(mood);
    }
    if (sent) await writeQueuedMoods(userId, remaining);
    return sent;
  } finally {
    flushing = false;
  }
}

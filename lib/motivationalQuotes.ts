// Motivational quotes local schedule (Varun, 26 Dec 2026).
// Sab roles (Student/Peer/Expert/Admin) ke liye ek hi schedule:
// 5:00 Good Morning, 9/12/15/18 quote, 21:30 Good Night.
// Quotes Varun ke approve kiye Hinglish shabdon mein hi hain;
// app English hai isliye sirf title (Good Morning/Good Night)
// English hai. Har notification mein sahi emoji hai: Good
// Morning mein ugta suraj, Good Night mein alag-alag taare,
// quotes mein smiley/hansne/aag/laal-gulaabi dil jo sahi lage.
// 4 din ka cycle date se pakka hai (install/login ke din se
// nahi), isliye har phone par ek din ek hi quote aayega aur
// Din 4 ke baad Din 1 phir aayega.

export type MotivationalQuoteKind = 'good_morning' | 'quote' | 'good_night';

export interface MotivationalQuoteSlot {
  hour: number;
  minute: number;
  kind: MotivationalQuoteKind;
  title: string;
  quote: string;
  emoji: string;
}

export interface PlannedMotivationalQuote extends MotivationalQuoteSlot {
  /** Cycle ka din, 1 se 4. */
  cycleDay: number;
  fireAt: Date;
  /** Ek slot ki pakki pehchan, duplicate rokne ke liye. */
  slotKey: string;
  body: string;
}

const slot = (
  hour: number,
  minute: number,
  kind: MotivationalQuoteKind,
  title: string,
  quote: string,
  emoji: string,
): MotivationalQuoteSlot => ({ hour, minute, kind, title, quote, emoji });

// Din 1 se Din 4 tak, har din 6 slot. Quote ke shabd exact hain;
// emoji body ke aakhir mein judta hai, shabd nahi badalte.
export const MOTIVATIONAL_QUOTE_DAYS: readonly (readonly MotivationalQuoteSlot[])[] = [
  [
    slot(5, 0, 'good_morning', 'Good Morning 🌅', 'Aaj ka din tumhara hai, ek chhota kadam se shuru karo.', '🌅❤️'),
    slot(9, 0, 'quote', 'Calm Space 😊', 'Chhota kadam bhi kadam hota hai.', '😊'),
    slot(12, 0, 'quote', 'Calm Space 🔥', 'Rukna mat, dheere chalna bhi aage badhna hai.', '🔥'),
    slot(15, 0, 'quote', 'Calm Space 🔥', 'Tum kar sakte ho, bas ek baar aur koshish karo.', '🔥'),
    slot(18, 0, 'quote', 'Calm Space 🔥', 'Aaj ki mehnat kal ki taakat hai.', '🔥'),
    slot(21, 30, 'good_night', 'Good Night ⭐', 'Aaj ke liye itna kaafi hai, aaram karo.', '⭐💖'),
  ],
  [
    slot(5, 0, 'good_morning', 'Good Morning 🌅', 'Nayi subah, nayi ummeed.', '🌅🩷'),
    slot(9, 0, 'quote', 'Calm Space 🔥', 'Mushkil hai, namumkin nahi.', '🔥'),
    slot(12, 0, 'quote', 'Calm Space ❤️', 'Apne aap par bharosa rakho.', '❤️'),
    slot(15, 0, 'quote', 'Calm Space 😄', 'Galti se seekho, galti se daro mat.', '😄'),
    slot(18, 0, 'quote', 'Calm Space 😊', 'Jo aaj seekha, wo kal kaam aayega.', '😊'),
    slot(21, 30, 'good_night', 'Good Night 🌟', 'Kal phir nayi shuruaat hogi.', '🌟🩷'),
  ],
  [
    slot(5, 0, 'good_morning', 'Good Morning 🌅', 'Muskurao, din achha jayega.', '🌅😊'),
    slot(9, 0, 'quote', 'Calm Space 😊', 'Ek samay par ek kaam karo.', '😊'),
    slot(12, 0, 'quote', 'Calm Space 🩷', 'Thak gaye ho to aaram karo, haar mat mano.', '🩷'),
    slot(15, 0, 'quote', 'Calm Space ❤️', 'Tum akele nahi ho, madad maangna kamzori nahi hai.', '❤️💖'),
    slot(18, 0, 'quote', 'Calm Space 😄', 'Chhoti jeet bhi jeet hoti hai.', '😄'),
    slot(21, 30, 'good_night', 'Good Night ✨', 'Man ko shaant rakho, neend achhi aayegi.', '✨💗'),
  ],
  [
    slot(5, 0, 'good_morning', 'Good Morning 🌅', 'Aaj kuch achha zaroor hoga.', '🌅💖'),
    slot(9, 0, 'quote', 'Calm Space 😊', 'Dhyaan se chalo, manzil paas hai.', '😊'),
    slot(12, 0, 'quote', 'Calm Space 🩷', 'Apni raftaar se chalo, dusron se tulna mat karo.', '🩷'),
    slot(15, 0, 'quote', 'Calm Space 🔥', 'Har din ek naya mauka hai.', '🔥'),
    slot(18, 0, 'quote', 'Calm Space ❤️', 'Tumne aaj bhi koshish ki, yahi badi baat hai.', '❤️🔥'),
    slot(21, 30, 'good_night', 'Good Night 💫', 'Kal milte hain nayi taakat ke saath.', '💫🌠'),
  ],
];

/** Local date ka cycle din (1-4). Date ke hisaab se pakka hai. */
export function motivationalCycleDay(date: Date): number {
  const dayNumber = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000,
  );
  return ((dayNumber % 4) + 4) % 4 + 1;
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * Aaj se aage ke `days` din ke woh slot jo abhi aaye nahi hain.
 * Local schedule ek-ek DATE notification hai (4 din ka cycle
 * DAILY trigger se nahi ban sakta), isliye app khulte hi aage
 * ka window phir bhar diya jaata hai; band app mein lage hue
 * slot apne samay par aate hain.
 */
export function planMotivationalQuotes(
  now: Date,
  days: number,
): PlannedMotivationalQuote[] {
  const planned: PlannedMotivationalQuote[] = [];
  const windowDays = Math.max(1, Math.floor(days));
  for (let offset = 0; offset < windowDays; offset += 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const cycleDay = motivationalCycleDay(date);
    for (const entry of MOTIVATIONAL_QUOTE_DAYS[cycleDay - 1]) {
      const fireAt = new Date(
        date.getFullYear(), date.getMonth(), date.getDate(),
        entry.hour, entry.minute, 0, 0,
      );
      if (fireAt.getTime() <= now.getTime()) continue;
      planned.push({
        ...entry,
        cycleDay,
        fireAt,
        slotKey:
          `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
          `-${pad(entry.hour)}:${pad(entry.minute)}`,
        body: `${entry.quote} ${entry.emoji}`,
      });
    }
  }
  return planned;
}

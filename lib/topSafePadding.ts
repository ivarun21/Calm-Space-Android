import { StatusBar } from 'react-native';
import { initialWindowMetrics } from 'react-native-safe-area-context';

// Har phone par data upar wali navigation/status bar se neeche
// rahe (Varun, 25 Dec 2026): background colour poori screen par
// upar tak jata hai, lekin button/text bar ke neeche hi aata hai.
// Kuch phones par StatusBar.currentHeight 0 aata hai (edge-to-edge)
// aur kuch par notch/Dynamic Island ki unchai zyada hoti hai,
// isliye phone ki asal upar wali jagah (safe-area inset) bhi
// ginni padti hai. minimum design ki jagah hai, extra bar ke
// neeche ki khaali jagah.
export function topSafePadding(minimum = 50, extra = 20): number {
  return Math.max(
    minimum,
    (initialWindowMetrics?.insets.top ?? 0) + extra,
    (StatusBar.currentHeight ?? 0) + extra,
  );
}

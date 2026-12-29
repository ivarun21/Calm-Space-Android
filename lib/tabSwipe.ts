/**
 * Finger swipe se tab badalna (Varun, 29 Dec 2026).
 * Sirf tab screens par chalta hai jahan fixed bar dikhta hai;
 * chat/message/doodle jaisi screens par handler hi register
 * nahi hota, isliye chat scroll se koi takraav nahi.
 * Upar-neeche scroll kabhi nahi chheen-ta: swipe tabhi pakda
 * jata hai jab ungli saaf dayein-bayein chali ho.
 */
type TabSwipeHandler = (direction: 1 | -1) => void;

let handler: TabSwipeHandler | null = null;

export function registerTabSwipe(next: TabSwipeHandler | null) {
  handler = next;
}

export function hasTabSwipe() {
  return handler !== null;
}

/** Ungli ki chaal tab-swipe hai ya aam scroll? */
export function isTabSwipeMove(dx: number, dy: number) {
  return Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 2.2;
}

/** Chhodne par tab badle ya nahi: lambi chaal ya tez jhatka. */
export function tabSwipeDirection(
  dx: number,
  dy: number,
  vx: number,
): 1 | -1 | 0 {
  if (Math.abs(dx) <= Math.abs(dy) * 1.6) return 0;
  if (Math.abs(dx) < 64 && Math.abs(vx) < 0.45) return 0;
  // Bayein swipe = agla tab, dayein swipe = pichhla tab.
  return dx < 0 ? 1 : -1;
}

export function fireTabSwipe(direction: 1 | -1) {
  handler?.(direction);
}

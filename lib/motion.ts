// Halki, tez motion ek jagah se: purane phone par bhi smooth.
// Screen/modal/tab sab chhoti native animation use karte hain,
// lambi ya JS-thread wali animation nahi (Varun, 29 Dec 2026).
export const MOTION = {
  screenMs: 100,
  tabBubbleMs: 130,
  tabScaleMs: 90,
  modal: 'fade',
} as const;

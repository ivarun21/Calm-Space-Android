import { useEffect, useState } from 'react';
import { msUntilPresenceOffline, presenceLabel } from './chatDates';

/**
 * Chat header ka Online/Last seen label, timer ke saath.
 *
 * Sirf label bana lena kaafi nahi tha: Expert taraf label sirf
 * naye message par dobara banta tha, isliye window khatm hone ke
 * baad bhi purana "Online" atka rehta tha. Yeh hook Online
 * khatm hone ke exact pal par ek timer lagata hai aur label
 * khud Last seen par badal jata hai — Student aur Expert dono
 * chat yahi hook use karti hain, isliye dono taraf ek hi
 * window aur ek hi refresh rule hai.
 */
export function usePresenceLabel(lastMessageAt: string | null): string {
  const [, setTick] = useState(0);

  useEffect(() => {
    const remaining = msUntilPresenceOffline(lastMessageAt, Date.now());
    if (remaining === null) return;
    // Exact expiry par refresh; saath mein 30s ka safety tick bhi,
    // taaki background mein timer late chale to bhi stale Online
    // zyada der na tike. Expiry ke baad dono band.
    const safety = setInterval(() => setTick((tick) => tick + 1), 30_000);
    const expiry = setTimeout(() => {
      clearInterval(safety);
      setTick((tick) => tick + 1);
    }, remaining + 250);
    return () => {
      clearInterval(safety);
      clearTimeout(expiry);
    };
  }, [lastMessageAt]);

  // Render hamesha abhi ke time se: tick sirf dobara render
  // karwata hai, purana `now` label ko galat nahi kar sakta.
  return presenceLabel(lastMessageAt, Date.now());
}

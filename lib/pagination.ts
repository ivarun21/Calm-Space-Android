// Shared list pagination.
export const PAGE_SIZE = 20;
// Feed memory limit (20 Dec 2026): kitne bhi posts hon, phone par
// ek samay mein sabse taaza 200 hi rehte hain — purane phone par
// lambi list scroll/memory slow na kare.
export const FEED_MAX_POSTS = 200;
export const FEED_MAX_PAGES = Math.ceil(FEED_MAX_POSTS / PAGE_SIZE);
export function trimFeed<T>(items: readonly T[]): T[] {
  return items.length > FEED_MAX_POSTS
    ? items.slice(0, FEED_MAX_POSTS)
    : [...items];
}
export function pageRange(page: number, size = PAGE_SIZE): [number, number] {
  const start = Math.max(0, page) * size;
  return [start, start + size - 1];
}
export function nextPageParam(lastPageLength: number, allPagesLength: number, size = PAGE_SIZE): number | undefined {
  return lastPageLength >= size ? allPagesLength : undefined;
}
export function mergePages<T extends { id: string }>(pages: readonly (readonly T[])[]): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const page of pages) for (const item of page) {
    if (!seen.has(item.id)) { seen.add(item.id); merged.push(item); }
  }
  return merged;
}

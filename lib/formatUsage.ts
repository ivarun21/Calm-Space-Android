// App usage time hours aur minutes ke combination me dikhao:
// 135 minutes -> "2 hours 15 minutes", 45 -> "45 minutes".
export function formatUsageMinutes(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes || 0));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} minute${rest === 1 ? '' : 's'}`;
  const hourText = `${hours} hour${hours === 1 ? '' : 's'}`;
  if (rest === 0) return hourText;
  return `${hourText} ${rest} minute${rest === 1 ? '' : 's'}`;
}

// Chhoti jagah ke liye: 135 -> "2h 15m", 45 -> "45m", 60 -> "1h".
export function formatUsageShort(totalMinutes: number): string {
  const minutes = Math.max(0, Math.round(totalMinutes || 0));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

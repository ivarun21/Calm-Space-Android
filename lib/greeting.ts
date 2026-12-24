// Student aur Expert home dono ka ek hi greeting/icon logic —
// pehle dono screens me alag copy thi, ek jagah badlo to doosri
// purani reh jaati thi.

export function getGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  return hour < 12 ? 'Morning Calm' : hour < 17 ? 'Afternoon Calm' : hour < 21 ? 'Evening Calm' : 'Night Calm';
}

// Small icon beside the date follows the time of day: rising sun
// in the morning, sun through the day, setting sun in the evening,
// moon at night.
export function timeOfDayIcon(now: Date = new Date()) {
  const time = now.getHours() + now.getMinutes() / 60;
  if (time >= 5 && time < 8) return { name: 'weather-sunset-up' as const, color: '#E08A2E' };
  if (time >= 8 && time < 17) return { name: 'weather-sunny' as const, color: '#E8A812' };
  if (time >= 17 && time < 19.5) return { name: 'weather-sunset-down' as const, color: '#D96C4A' };
  return { name: 'weather-night' as const, color: '#6E6A85' };
}

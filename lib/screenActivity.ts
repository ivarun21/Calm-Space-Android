import { useEffect, useRef } from 'react';
import { usePathname } from 'expo-router';
import { recordAudit } from './integrity';

// Har screen khulne ka log: Toolkit, Settings, Calendar, Messages,
// Community, Journal — jo bhi khule, Activity Logs me dikhega.
// Login/register jaise public page log nahi hote.
const SKIP = ['/', '/login', '/register', '/forgot-password', '/reset-password',
  '/terms', '/privacy', '/help'];

const NAMES: Record<string, string> = {
  home: 'Home',
  toolkit: 'Toolkit',
  'toolkit-breathing': 'Breathing',
  'toolkit-focus': 'Focus',
  'toolkit-grounding': 'Grounding',
  'toolkit-movement': 'Movement',
  'mandala-editor': 'Mandala',
  'three-minute-gratitude': 'Gratitude',
  doodle: 'Doodle',
  journal: 'Journal',
  settings: 'Settings',
  messages: 'Messages',
  'new-chat': 'New Chat',
  chat: 'Chat',
  community: 'Community',
  stats: 'Stats',
  'mood-history': 'Mood Calendar',
  calendar: 'Calendar',
  schedule: 'Schedule Calendar',
  consultations: 'Consultations',
  clients: 'Clients',
  peer: 'Peer',
  support: 'Support',
  learning: 'Learning',
  announcements: 'Announcements',
  'activity-logs': 'Activity Logs',
  emergency: 'Emergency SOS',
  booking: 'Booking',
  sessions: 'Sessions',
  profile: 'Profile',
};

export function screenLabel(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean)
    .filter((part) => !part.startsWith('(') && !part.startsWith('['));
  const last = parts[parts.length - 1] ?? '';
  if (NAMES[last]) return NAMES[last];
  return last
    .split('-')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ') || 'Home';
}

export function useScreenActivityLogging(userId: string | null) {
  const pathname = usePathname();
  const lastLoggedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!userId || !pathname || SKIP.includes(pathname)) return;
    const key = `${userId}:${pathname}`;
    if (lastLoggedRef.current === key) return;
    lastLoggedRef.current = key;
    void recordAudit('screen.open', 'screen', null, {
      screen: screenLabel(pathname),
      route: pathname,
    });
  }, [userId, pathname]);
}

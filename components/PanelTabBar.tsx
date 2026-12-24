import { useRouter } from 'expo-router';
import { GlassTabBar, type GlassTabItem } from '@/components/GlassTabBar';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { useAdminBadges } from '@/lib/useAdminBadges';
import { useAuth } from '@/providers/AuthProvider';

export type Panel = 'student' | 'expert' | 'admin';

interface PanelTabBarProps {
  panel: Panel;
  /** Current section key, e.g. 'sos' or 'settings'. */
  active: string;
  /** Peer students also get a Peer tab in their bar. */
  isPeer?: boolean;
  registration?: string;
}

/**
 * Light pill tab bar (#F6F4FD, blue active, plain icons) matching
 * the student-home design bar; the look lives in GlassTabBar.
 * The same bottom tab bar as home, also on the SOS and Settings
 * pages, so those pages do not feel like separate screens and need
 * no back button. Tabs that live inside home (Mood, Community,
 * Logs) open the home page with a tab param.
 */
export function PanelTabBar({ panel, active, isPeer, registration }: PanelTabBarProps) {
  const router = useRouter();
  const unreadMessages = useUnreadMessageCount();
  const { session } = useAuth();
  // Support Team: Settings tab par help messages ka red-dot number.
  const { helpCount } = useAdminBadges(session?.user.id, panel === 'admin');
  const go = (href: string) => () => {
    if (href) router.replace(href as never);
  };
  // Home tab par wapas jaana matlab stack me pehle se khuli Home
  // par hi lautna hai. replace se dusri Home copy stack par ban
  // jaati thi: back dabane par purani Home phir dikhti thi aur
  // dono copies alag-alag tab state rakhti thi. dismissTo usi ek
  // Home par pop karta hai aur tab param usi par laga deta hai;
  // Home stack me na ho (seedha Settings khula ho) to woh current
  // screen ki jagah Home rakh deta hai, click kabhi atakta nahi.
  const goHome = (href: string) => () => {
    router.dismissTo(href as never);
  };

  let items: GlassTabItem[] = [];
  if (panel === 'student') {
    const reg = registration ? `&registration=${registration}` : '';
    const regOnly = registration ? `?registration=${registration}` : '';
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: goHome(`/student/student-home?tab=home${reg}`) },
      { key: 'mood', label: 'Stats', icon: 'bar-chart', active: active === 'mood', onPress: goHome(`/student/student-home?tab=mood${reg}`) },
      { key: 'community', label: 'Community', icon: 'people', active: active === 'community', onPress: active === 'community' ? () => {} : go('/student/buddy-connect') },
      { key: 'messages', label: 'Messages', icon: 'chatbubbles', active: active === 'messages', badge: unreadMessages, onPress: active === 'messages' ? () => {} : go('/student/message') },
      ...(isPeer ? [{ key: 'peer', label: 'Peer', icon: 'heart-outline' as const, active: active === 'peer', onPress: goHome(`/student/student-home?tab=peer${reg}`) }] : []),
      { key: 'setting', label: 'Settings', icon: 'settings-outline', active: active === 'setting' || active === 'settings', onPress: active === 'setting' || active === 'settings' ? () => {} : go(`/student/student-setting${regOnly}`) },
    ];
  } else if (panel === 'expert') {
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: goHome('/expert/expert-home?tab=home') },
      { key: 'mood', label: 'Stats', icon: 'bar-chart', active: active === 'mood', onPress: goHome('/expert/expert-home?tab=mood') },
      { key: 'community', label: 'Community', icon: 'people', active: active === 'community', onPress: goHome('/expert/expert-home?tab=community') },
      { key: 'messages', label: 'Messages', icon: 'chatbubbles', active: active === 'messages', badge: unreadMessages, onPress: active === 'messages' ? () => {} : go('/expert/consultation') },
      { key: 'settings', label: 'Settings', icon: 'settings-outline', active: active === 'settings', onPress: active === 'settings' ? () => {} : go('/expert/expert-setting') },
    ];
  } else {
    items = [
      { key: 'home', label: 'Overview', icon: 'grid-outline', active: active === 'home', onPress: goHome('/admin/admin-home?tab=home') },
      { key: 'community', label: 'Moderation', icon: 'shield-checkmark-outline', active: active === 'community', onPress: goHome('/admin/admin-home?tab=community') },
      { key: 'logs', label: 'Safety', icon: 'list-outline', active: active === 'logs' || active === 'sos', onPress: goHome('/admin/admin-home?tab=logs') },
      { key: 'messages', label: 'Messages', icon: 'chatbubbles', active: active === 'messages', badge: unreadMessages, onPress: active === 'messages' ? () => {} : go('/admin/message') },
      { key: 'settings', label: 'Settings', icon: 'settings', active: active === 'settings', badge: helpCount, onPress: active === 'settings' ? () => {} : go('/admin/admin-setting') },
    ];
  }

  return <GlassTabBar items={items} />;
}

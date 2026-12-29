import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { GlassTabBar, type GlassTabItem } from '@/components/GlassTabBar';
import { tabBarRoute } from '@/lib/tabBarRoute';
import { useUnreadMessageCount } from '@/lib/unreadMessages';
import { useAdminBadges } from '@/lib/useAdminBadges';
import { useCommunityBadge } from '@/lib/useCommunityBadge';
import { useAuth } from '@/providers/AuthProvider';
import { useProfile } from '@/api/Profile';
import { useEffect, useRef } from 'react';
import { registerTabSwipe } from '@/lib/tabSwipe';

/**
 * Ek hi fixed tab bar poori app ke liye (Varun, 29 Dec 2026):
 * root layout mein hamesha mounted rehta hai, screen badalne par
 * naya bar nahi khulta, sirf bubble naye tab par slide hota hai.
 * Pehle har screen apna alag bar lagati thi (Admin Messages par
 * bhi alag), isliye screen khulte hi bar naya khulne jaisa lagta
 * tha. Panel aur active tab route se bante hain; liquid-glass
 * bubble, badge number aur routes bilkul wahi hain.
 */
export function FixedTabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ tab?: string }>();
  const route = tabBarRoute(pathname, params.tab);
  const { session } = useAuth();
  const { data: profile } = useProfile(session?.user.id);
  const unreadMessages = useUnreadMessageCount();
  const { helpCount, reportCount } = useAdminBadges(
    session?.user.id,
    route?.panel === 'admin',
  );
  const { communityBadge, markCommunitySeen } = useCommunityBadge(session?.user.id);

  const panel = route?.panel ?? 'student';
  const active = route?.active ?? 'home';
  const isPeer = profile?.type === 'PEER';
  const registration = profile?.registration_number
    ? String(profile.registration_number)
    : undefined;

  // Home ke andar wale tab (Stats/Community/Moderation/Safety)
  // home screen ke tab param se chalte hain. Home pehle se khula
  // ho to sirf param badlo; dusri screen se dismissTo usi ek
  // Home par pop karta hai, dusri copy kabhi nahi banti.
  const goHomeTab = (homePath: string, tab: string, extra = '') => () => {
    if (pathname === homePath) {
      router.setParams({ tab, ...(extra ? { mod: extra } : {}) } as never);
    } else {
      router.dismissTo(`${homePath}?tab=${tab}${extra ? `&mod=${extra}` : ''}` as never);
    }
  };
  // Alag screen wale tab (Community/Settings/Messages): Home se
  // push (back se Home wapas), baaki tab screens se replace, taaki
  // tab screens ki lambi stack na bane.
  const goScreen = (href: string, fromHome: boolean) => () => {
    if (fromHome) router.push(href as never);
    else router.replace(href as never);
  };

  let items: GlassTabItem[] = [];
  if (panel === 'student') {
    const reg = registration ? `&registration=${registration}` : '';
    const onHome = pathname === '/student/student-home';
    const homeTab = (tab: string) => () => {
      if (onHome) router.setParams({ tab } as never);
      else router.dismissTo(`/student/student-home?tab=${tab}${reg}` as never);
    };
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: homeTab('home') },
      { key: 'mood', label: 'Stats', icon: 'bar-chart', active: active === 'mood', onPress: homeTab('mood') },
      {
        key: 'community', label: 'Community', icon: 'people',
        active: active === 'community', badge: communityBadge,
        onPress: active === 'community'
          ? () => {}
          : () => { void markCommunitySeen(); goScreen('/student/buddy-connect', onHome)(); },
      },
      ...(isPeer
        ? [{ key: 'peer', label: 'Peer', icon: 'heart-outline' as const, active: active === 'peer', onPress: homeTab('peer') }]
        : []),
      {
        key: 'setting', label: 'Settings', icon: 'settings-outline',
        active: active === 'setting',
        onPress: active === 'setting'
          ? () => {}
          : goScreen(`/student/student-setting${registration ? `?registration=${registration}` : ''}`, onHome),
      },
    ];
  } else if (panel === 'expert') {
    const onHome = pathname === '/expert/expert-home';
    items = [
      { key: 'home', label: 'Home', icon: 'home', active: active === 'home', onPress: goHomeTab('/expert/expert-home', 'home') },
      { key: 'mood', label: 'Stats', icon: 'bar-chart', active: active === 'mood', onPress: goHomeTab('/expert/expert-home', 'mood') },
      {
        key: 'community', label: 'Community', icon: 'people',
        active: active === 'community', badge: communityBadge,
        onPress: () => { void markCommunitySeen(); goHomeTab('/expert/expert-home', 'community')(); },
      },
      {
        key: 'settings', label: 'Settings', icon: 'settings-outline',
        active: active === 'settings',
        onPress: active === 'settings' ? () => {} : goScreen('/expert/expert-setting', onHome),
      },
    ];
  } else {
    const onHome = pathname === '/admin/admin-home';
    items = [
      { key: 'home', label: 'Overview', icon: 'grid-outline', active: active === 'home', onPress: goHomeTab('/admin/admin-home', 'home') },
      {
        key: 'community', label: 'Moderation', icon: 'shield-checkmark-outline',
        active: active === 'community', badge: helpCount + reportCount,
        onPress: goHomeTab('/admin/admin-home', 'community', 'reports'),
      },
      { key: 'logs', label: 'Safety', icon: 'list-outline', active: active === 'logs', onPress: goHomeTab('/admin/admin-home', 'logs') },
      {
        key: 'messages', label: 'Messages', icon: 'chatbubbles',
        active: active === 'messages', badge: unreadMessages,
        onPress: active === 'messages' ? () => {} : goScreen('/admin/message', onHome),
      },
      {
        key: 'settings', label: 'Settings', icon: 'settings',
        active: active === 'settings',
        onPress: active === 'settings' ? () => {} : goScreen('/admin/admin-setting', onHome),
      },
    ];
  }

  // Finger swipe se tab badle (Varun, 29 Dec 2026): sirf tab
  // screens par, chat/message/emergency par kabhi nahi, taaki
  // chat scroll se takraav na ho. Swipe par wahi onPress chalta
  // hai jo tap par chalta hai, badge/routes same rehte hain.
  const swipeItemsRef = useRef(items);
  swipeItemsRef.current = items;
  const swipeEnabled =
    !!route && active !== 'messages' && active !== 'sos';
  useEffect(() => {
    if (!swipeEnabled) {
      registerTabSwipe(null);
      return;
    }
    registerTabSwipe((direction) => {
      const tabs = swipeItemsRef.current;
      const current = tabs.findIndex((item) => item.active);
      const next = tabs[current + direction];
      if (current >= 0 && next) next.onPress();
    });
    return () => registerTabSwipe(null);
  }, [swipeEnabled, pathname, active]);

  // Bar kabhi unmount nahi hota: jin screens par bar nahi hai
  // wahan sirf chhupa rehta hai, bubble ki jagah yaad rehti hai.
  return <GlassTabBar items={items} hidden={!route} />;
}

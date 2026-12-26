// Expo Router route entry: keep URL stable; render the feature screen.
// Support Team ki nayi chat bhi admin panel ke andar hi khulti hai.
import NewChatScreen from '@/src/features/shared/screens/NewChatScreen';

export default function AdminNewChat() {
  return <NewChatScreen chatPathname="/admin/chat" />;
}

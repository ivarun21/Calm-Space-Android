// Expo Router route entry: keep URL stable; render the feature screen.
import NewChatScreen from '@/src/features/shared/screens/NewChatScreen';

export default function StudentNewChat() {
  return <NewChatScreen chatPathname="/student/chat" />;
}

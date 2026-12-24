// Chat khulte hi "No messages" flash rokne ka niyam.
// Empty state tabhi dikhe jab cache check + pehla server load
// pura ho jaye aur sach mein koi message na ho.

export type ChatBodyState = 'skeleton' | 'empty' | 'messages' | 'error';

export function resolveChatBodyState(input: {
  messageCount: number;
  initialLoadDone: boolean;
  loadFailed?: boolean;
}): ChatBodyState {
  if (input.messageCount > 0) return 'messages';
  if (!input.initialLoadDone) return 'skeleton';
  if (input.loadFailed) return 'error';
  return 'empty';
}

// Footer count tabhi dikhao jab cache ya pehla load aa jaye:
// load ke dauraan "0 active conversations" jhooth hai.
export function inboxFooterText(input: {
  conversationCount: number;
  initialLoadDone: boolean;
  searchCount?: number | null;
}): string {
  if (input.searchCount != null) {
    return `${input.searchCount} conversation${input.searchCount === 1 ? '' : 's'} found`;
  }
  if (!input.initialLoadDone && input.conversationCount === 0) {
    return 'Loading conversations...';
  }
  return `${input.conversationCount} active conversation${input.conversationCount === 1 ? '' : 's'}`;
}

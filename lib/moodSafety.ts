// Pure mood safety helpers, independently testable without React Native.
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isCurrentMoodAccount(requestedUserId: string, authenticatedUserId: string | undefined): boolean {
  return requestedUserId.length > 0 && authenticatedUserId === requestedUserId;
}

export function createMoodSaveGate() {
  let busy = false;
  return {
    enter: () => {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave: () => { busy = false; },
  };
}

// Auto-refresh intervals for all screens, in milliseconds.

export const RefreshConfig = {
  // Chat page - Most frequent updates for real-time messaging
  CHAT_REFRESH_INTERVAL: 20000, // 20 seconds
  
  // Message/Conversation list - Frequent updates to show new messages
  MESSAGES_REFRESH_INTERVAL: 30000, // 30 seconds
  
  // Client/Session lists - Moderate updates for session management
  CLIENT_LIST_REFRESH_INTERVAL: 45000, // 45 seconds
  
  // Home pages - Less frequent updates for general content
  HOME_REFRESH_INTERVAL: 60000, // 60 seconds (1 minute)
  
  // AI/Learning pages - Slower updates for content that changes less often
  CONTENT_REFRESH_INTERVAL: 120000, // 120 seconds (2 minutes)
  
  // Status/Notification checks - Very frequent for real-time status
  STATUS_CHECK_INTERVAL: 15000, // 15 seconds
  
  // Background sync - Periodic background data sync
  BACKGROUND_SYNC_INTERVAL: 300000, // 300 seconds (5 minutes)
};

// Direct Firebase Cloud Messaging (FCM V1) — Expo push service
// istemal nahi hota, isliye Expo credentials/keystore ki zaroorat
// nahi. Service account sirf Supabase secret
// FCM_SERVICE_ACCOUNT_JSON mein rehta hai, repo mein kabhi nahi.

export interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

const EXPO_TOKEN_PATTERN = /^(?:ExpoPushToken|ExponentPushToken)\[[^\]]+\]$/
// FCM registration token: lamba, colon/underscore/dash wala.
const FCM_TOKEN_PATTERN = /^[A-Za-z0-9_:\-.]{20,4096}$/

export function isFcmToken(value: unknown): value is string {
  return typeof value === 'string' &&
    !EXPO_TOKEN_PATTERN.test(value) && FCM_TOKEN_PATTERN.test(value)
}

export function parseServiceAccount(raw: string | undefined): FcmServiceAccount | null {
  if (!raw) return null
  try {
    // Secret dashboard mein haath se paste hota hai: aas-paas
    // code-fence/extra text, ya poora JSON ek string ke roop mein
    // (double-encoded) aa jaye to bhi asal JSON nikaal lo.
    // 26 Dec 2026 ko paste ki hui value parse nahi ho rahi thi,
    // isliye har push PUSH_NOT_CONFIGURED par ruk raha tha.
    let text = raw.trim()
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (fence) text = fence[1].trim()
    if (!text.startsWith('{') && !text.startsWith('"')) {
      const start = text.indexOf('{')
      const end = text.lastIndexOf('}')
      if (start >= 0 && end > start) text = text.slice(start, end + 1)
    }
    let parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'string') parsed = JSON.parse(parsed)
    if (!parsed || typeof parsed !== 'object') return null
    const account = parsed as Record<string, unknown>
    if (typeof account.project_id !== 'string' || !account.project_id ||
        typeof account.client_email !== 'string' || !account.client_email ||
        typeof account.private_key !== 'string' || !account.private_key.includes('PRIVATE KEY')) {
      return null
    }
    return {
      project_id: account.project_id,
      client_email: account.client_email,
      private_key: account.private_key.replace(/\\n/g, '\n'),
    }
  } catch {
    return null
  }
}

export interface FcmNotification {
  title: string;
  body: string;
  channelId: string;
  data: Record<string, string>;
  /**
   * App icon badge number. Sirf announcement / message /
   * community post par bheja jaata hai; baaki type par ye
   * rakho hi mat (ya 0), taaki band app mein bhi icon par
   * number na badhe.
   */
  badgeCount?: number;
}

/** Badge sirf in teen type par; baaki par number kabhi nahi. */
export const BADGE_PUSH_TYPES = ['message', 'announcement', 'community_post']

export function isBadgePushType(type: unknown): boolean {
  return typeof type === 'string' && BADGE_PUSH_TYPES.includes(type)
}

/**
 * Is push ke liye icon badge number kitna jayega. Badge wala
 * type na ho to 0 — payload mein notification_count aayega
 * hi nahi. Badge wale type par kam se kam 1.
 */
export function badgeCountForPush(
  type: unknown,
  requested: number | undefined,
): number {
  if (!isBadgePushType(type)) return 0
  return Number.isFinite(requested) && (requested as number) > 0
    ? Math.floor(requested as number)
    : 1
}

export function buildFcmMessage(token: string, note: FcmNotification) {
  const badgeCount = badgeCountForPush(note.data?.type, note.badgeCount)
  return {
    message: {
      token,
      notification: { title: note.title, body: note.body },
      data: note.data,
      android: {
        priority: 'HIGH',
        ttl: '3600s',
        notification: {
          channel_id: note.channelId,
          sound: 'default',
          notification_priority: 'PRIORITY_MAX',
          visibility: 'PUBLIC',
          default_sound: true,
          default_vibrate_timings: true,
          // Band app mein icon number yahi se aata hai. Sirf
          // badge wale type par; baaki par ye field hi nahi,
          // isliye unse number nahi badhega.
          ...(badgeCount > 0 ? { notification_count: badgeCount } : {}),
        },
      },
      // iOS par bhi wahi niyam: badge sirf teen type par.
      ...(badgeCount > 0
        ? { apns: { payload: { aps: { badge: badgeCount } } } }
        : {}),
    },
  }
}

/** Token ab kaam ka nahi (app uninstall / token badal gaya). */
export function isDeadTokenError(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false
  const error = (payload as { error?: unknown }).error
  if (!error || typeof error !== 'object') return false
  const status = String((error as { status?: unknown }).status ?? '')
  if (status === 'UNREGISTERED') return true
  const details = (error as { details?: unknown }).details
  if (Array.isArray(details)) {
    return details.some((d) =>
      d !== null && typeof d === 'object' &&
      String((d as { errorCode?: unknown }).errorCode ?? '') === 'UNREGISTERED')
  }
  return false
}

const base64Url = (bytes: Uint8Array): string => {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const encodeJson = (value: unknown): string =>
  base64Url(new TextEncoder().encode(JSON.stringify(value)))

function pemToDer(pem: string): ArrayBuffer {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

let cachedToken: { value: string; expiresAt: number } | null = null

/** Service account se Google OAuth access token (FCM scope). */
export async function fcmAccessToken(
  account: FcmServiceAccount,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value
  }
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${encodeJson({ alg: 'RS256', typ: 'JWT' })}.${encodeJson({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToDer(account.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const jwt = `${unsigned}.${base64Url(new Uint8Array(signature))}`
  const response = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }).toString(),
  })
  if (!response.ok) return null
  const payload = await response.json().catch(() => null) as
    { access_token?: unknown; expires_in?: unknown } | null
  if (!payload || typeof payload.access_token !== 'string') return null
  const ttl = typeof payload.expires_in === 'number' ? payload.expires_in : 3600
  cachedToken = { value: payload.access_token, expiresAt: Date.now() + ttl * 1000 }
  return cachedToken.value
}

export interface FcmSendResult {
  accepted: number;
  deadTokens: string[];
  failed: number;
}

/** Har device token par alag FCM V1 message; dead token report hota
 * hai taaki caller use push_tokens se hata de. */
export async function sendFcm(
  account: FcmServiceAccount,
  tokens: string[],
  note: FcmNotification,
  fetchFn: typeof fetch = fetch,
): Promise<FcmSendResult | null> {
  const accessToken = await fcmAccessToken(account, fetchFn).catch(() => null)
  if (!accessToken) return null
  const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`
  let accepted = 0
  let failed = 0
  const deadTokens: string[] = []
  for (const token of tokens) {
    try {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildFcmMessage(token, note)),
      })
      if (response.ok) {
        accepted += 1
      } else {
        const payload = await response.json().catch(() => null)
        if (isDeadTokenError(payload)) deadTokens.push(token)
        else failed += 1
      }
    } catch {
      failed += 1
    }
  }
  return { accepted, deadTokens, failed }
}


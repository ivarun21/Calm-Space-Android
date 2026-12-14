import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { acceptedPushTickets } from './tickets.ts'
import { bearerToken, createDedupe, createRateLimiter, JSON_HEADERS, readJsonBody } from '../_shared/guard.ts'

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const EXPO_TOKEN_PATTERN = /^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$/
const MAX_MESSAGE_AGE_MS = 15 * 60 * 1000

const json = (status: number, result: Record<string, unknown>) =>
  new Response(JSON.stringify(result), { status, headers: JSON_HEADERS })

// One push per message, and a per-sender brake against notification spam.
const limiter = createRateLimiter(30, 60 * 1000)
const firstPushForMessage = createDedupe(MAX_MESSAGE_AGE_MS)

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' })

  const token = bearerToken(req)
  if (!token) return json(401, { error: 'UNAUTHORIZED' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json(503, { error: 'SERVICE_UNAVAILABLE' })

  try {
    const supabase = createClient(url, serviceKey)
    const { data: auth, error: authError } = await supabase.auth.getUser(token)
    if (authError || !auth.user) return json(401, { error: 'UNAUTHORIZED' })

    if (!limiter.allow(auth.user.id)) return json(429, { error: 'RATE_LIMITED' })

    const parsed = await readJsonBody(req, 4096)
    if (!parsed.ok) return json(parsed.status, { error: parsed.error })
    const { userIds, data } = parsed.body
    if (!Array.isArray(userIds) || userIds.length !== 1 ||
        typeof userIds[0] !== 'string' || !UUID_PATTERN.test(userIds[0])) {
      return json(400, { error: 'INVALID_RECIPIENT' })
    }

    // Broadcasts require a separately designed privileged policy. Fail closed for now.
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return json(400, { error: 'INVALID_REQUEST' })
    }
    const notification = data as Record<string, unknown>
    if (notification.type !== 'message' || notification.senderId !== auth.user.id) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    if (typeof notification.messageId !== 'string' ||
        !UUID_PATTERN.test(notification.messageId)) {
      return json(400, { error: 'INVALID_MESSAGE' })
    }

    // The request must reference a real, recent message authored by this user
    // for exactly this recipient. Client-supplied title/body are never trusted.
    const { data: message, error: messageError } = await supabase
      .from('messages')
      .select('sender_id, receiver_id, created_at')
      .eq('id', notification.messageId)
      .maybeSingle()
    if (messageError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
    if (!message || message.sender_id !== auth.user.id ||
        message.receiver_id !== userIds[0]) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    const messageAge = Date.now() - new Date(message.created_at).getTime()
    if (!Number.isFinite(messageAge) || messageAge < -60_000 ||
        messageAge > MAX_MESSAGE_AGE_MS) {
      return json(403, { error: 'PERMISSION_DENIED' })
    }
    // Replaying the same message id must not re-notify the recipient.
    if (!firstPushForMessage(notification.messageId as string)) {
      return json(200, { success: true, status: 'duplicate_suppressed' })
    }

    const { data: tokenRows, error: dbError } = await supabase
      .from('push_tokens')
      .select('push_token')
      .eq('user_id', userIds[0])
      .limit(20)
    if (dbError) return json(503, { error: 'SERVICE_UNAVAILABLE' })

    const expoTokens = [...new Set((tokenRows ?? [])
      .map((row: { push_token: unknown }) => row.push_token)
      .filter((value): value is string => typeof value === 'string' && EXPO_TOKEN_PATTERN.test(value)))]
    if (!expoTokens.length) return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' })

    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      // One message per token gives an independently checkable push ticket.
      body: JSON.stringify(expoTokens.map(to => ({
        to,
        sound: 'default',
        title: 'New message',
        body: 'You have a new message',
        data: { type: 'message', senderId: auth.user.id },
      }))),
    })
    if (!response.ok) return json(502, { error: 'PUSH_PROVIDER_FAILED' })
    let tickets: unknown
    try {
      tickets = await response.json()
    } catch {
      return json(502, { error: 'INVALID_PUSH_PROVIDER_RESPONSE' })
    }
    if (!acceptedPushTickets(tickets, expoTokens.length)) {
      return json(502, { error: 'PUSH_PROVIDER_REJECTED' })
    }
    // Expo acceptance is not delivery. Receipts must still be checked later.
    return json(200, { success: true, status: 'accepted', ticketCount: expoTokens.length })
  } catch {
    console.error('send-push failed')
    return json(500, { error: 'INTERNAL_SERVER_ERROR' })
  }
})

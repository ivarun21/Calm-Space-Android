import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { badgeCountForPush, isFcmToken, parseServiceAccount, sendFcm } from './fcm.ts'
import { bearerToken, createDedupe, createRateLimiter, JSON_HEADERS, readJsonBody } from '../_shared/guard.ts'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_MESSAGE_AGE_MS = 15 * 60 * 1000

const json = (status: number, result: Record<string, unknown>) =>
  new Response(JSON.stringify(result), { status, headers: JSON_HEADERS })

// One push per message, and a per-sender brake against notification spam.
const limiter = createRateLimiter(60, 60 * 1000)
const firstPushForMessage = createDedupe(MAX_MESSAGE_AGE_MS)

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' })

  const token = bearerToken(req)
  if (!token) return json(401, { error: 'UNAUTHORIZED' })

  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceKey) return json(503, { error: 'SERVICE_UNAVAILABLE' })
  // Direct FCM V1: service account sirf Supabase secret mein.
  // Secret na ho to pehle hi ruk jao, dedupe kharch na ho.
  const fcmAccount = parseServiceAccount(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON'))
  if (!fcmAccount) return json(503, { error: 'PUSH_NOT_CONFIGURED' })

  try {
    const supabase = createClient(url, serviceKey)
    const { data: auth, error: authError } = await supabase.auth.getUser(token)
    if (authError || !auth.user) return json(401, { error: 'UNAUTHORIZED' })

    if (!limiter.allow(auth.user.id)) return json(429, { error: 'RATE_LIMITED' })

    const parsed = await readJsonBody(req, 4096)
    if (!parsed.ok) return json(parsed.status, { error: parsed.error })
    const { userIds, data } = parsed.body

    // Event pushes (announcement / booking / community / help /
    // SOS / report / report action / new user): only the row id
    // travels. The server verifies the row, the actor and the
    // row's age, resolves recipients itself and uses fixed
    // private-safe text. Client title/body are never trusted.
    const event = (typeof data === 'object' && data !== null && !Array.isArray(data))
      ? data as Record<string, unknown> : null
    const EVENT_TYPES = [
      'announcement', 'booking', 'community_post',
      'help_request', 'sos', 'report', 'report_update', 'new_user',
    ]
    if (event && typeof event.type === 'string' && EVENT_TYPES.includes(event.type)) {
      if (typeof event.id !== 'string' || !UUID_PATTERN.test(event.id)) {
        return json(400, { error: 'INVALID_REQUEST' })
      }
      const eventId = event.id
      const fresh = (stamp: unknown) => {
        const age = Date.now() - new Date(String(stamp)).getTime()
        return Number.isFinite(age) && age >= -60_000 && age <= MAX_MESSAGE_AGE_MS
      }
      // Admin recipients for admin-only events; null = lookup failed.
      const adminIds = async (): Promise<string[] | null> => {
        const { data: admins, error } = await supabase.from('profiles')
          .select('id').eq('type', 'ADMIN').neq('id', auth.user.id).limit(100)
        if (error) return null
        return (admins ?? []).map((r: { id: string }) => r.id)
      }
      let recipientIds: string[] = []
      let title = 'Calm Space'
      let body = 'You have a new update'
      // Bina-badge channel naye _v2 id par hain (purane phone
      // par bane channel ka showBadge code se nahi badalta).
      // Icon badge sirf announcement/message/community par.
      let channelId = 'general_v2'
      if (event.type === 'announcement') {
        const { data: row, error } = await supabase.from('notifications')
          .select('sender_id, receiver_type, created_at').eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || row.sender_id !== auth.user.id) return json(403, { error: 'PERMISSION_DENIED' })
        // Announcements are expert/admin only. A student row that slipped
        // past RLS must not turn into a broadcast push.
        const { data: sender, error: senderError } = await supabase.from('profiles')
          .select('type').eq('id', auth.user.id).maybeSingle()
        if (senderError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!sender || !['EXPERT', 'ADMIN'].includes(String(sender.type))) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        if (!fresh(row.created_at)) return json(403, { error: 'PERMISSION_DENIED' })
        // Admin har announcement audience mein shamil hai; expert-
        // targeted announcement students ko kabhi nahi jaati.
        const audience: Record<string, string[]> = {
          ALL: ['STUDENT', 'PEER', 'EXPERT', 'ADMIN'],
          STUDENTS: ['STUDENT', 'PEER', 'ADMIN'],
          PEERS: ['PEER', 'ADMIN'],
          EXPERTS: ['EXPERT', 'ADMIN'],
        }
        const types = audience[String(row.receiver_type)] ?? []
        if (!types.length) return json(400, { error: 'INVALID_REQUEST' })
        const { data: profiles, error: pError } = await supabase.from('profiles')
          .select('id').in('type', types).neq('id', auth.user.id).limit(1000)
        if (pError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = (profiles ?? []).map((r: { id: string }) => r.id)
        title = 'New announcement'
        body = 'Open Calm Space to read the latest announcement'
        channelId = 'announcements'
      } else if (event.type === 'community_post') {
        // Nayi community post: post likhne wale ko chhod kar sabko
        // notification, app band ho tab bhi. Post ka content
        // notification me nahi jaata.
        const { data: row, error } = await supabase.from('community_post')
          .select('profile_id, created_at').eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || row.profile_id !== auth.user.id) return json(403, { error: 'PERMISSION_DENIED' })
        if (!fresh(row.created_at)) return json(403, { error: 'PERMISSION_DENIED' })
        const { data: profiles, error: pError } = await supabase.from('profiles')
          .select('id').neq('id', auth.user.id).limit(1000)
        if (pError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = (profiles ?? []).map((r: { id: string }) => r.id)
        title = 'New community post'
        body = 'Open Calm Space to see the new post'
        channelId = 'community'
      } else if (event.type === 'help_request') {
        // Help request -> Admin. Sender bind trigger sender_id ko
        // auth user se bandhta hai; bina login wali help ka koi
        // actor nahi hota, isliye us par push nahi banta.
        // Message ka text notification mein kabhi nahi jaata;
        // sirf content-report fallback row ko alag rakhne ke liye
        // uska prefix dekha jaata hai (woh 'report' event hai).
        const { data: row, error } = await supabase.from('help')
          .select('sender_id, message, created_at').eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || row.sender_id !== auth.user.id ||
            String(row.message ?? '').startsWith('[Content report]')) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        if (!fresh(row.created_at)) return json(403, { error: 'PERMISSION_DENIED' })
        const admins = await adminIds()
        if (!admins) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = admins
        title = 'New help request'
        body = 'Open Calm Space to read the help request'
        channelId = 'admin_v2'
      } else if (event.type === 'sos') {
        // SOS -> Admin. Location ke column (latitude/longitude/
        // address/naam) yahan select hi nahi hote, isliye woh
        // notification mein ja hi nahi sakte.
        const { data: row, error } = await supabase.from('student_locations')
          .select('student_reg, is_emergency, status, shared_at')
          .eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        const { data: actor, error: actorError } = await supabase.from('profiles')
          .select('registration_number').eq('id', auth.user.id).maybeSingle()
        if (actorError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row || row.is_emergency !== true || row.status !== 'active' ||
            !actor?.registration_number ||
            String(row.student_reg) !== String(actor.registration_number)) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        if (!fresh(row.shared_at)) return json(403, { error: 'PERMISSION_DENIED' })
        const admins = await adminIds()
        if (!admins) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = admins
        title = 'SOS alert'
        body = 'An SOS has been shared. Open Calm Space to view it'
        channelId = 'sos_v2'
      } else if (event.type === 'report') {
        // Nayi report -> Admin. Asal row content_reports mein;
        // woh na mile to help-table fallback row (sender bind
        // trigger se bandha hua) bhi chalti hai. Report ki wajah
        // ya content notification mein nahi jaata.
        const { data: row, error } = await supabase.from('content_reports')
          .select('reporter_id, status, created_at').eq('id', eventId).maybeSingle()
        let verified = Boolean(!error && row &&
          row.reporter_id === auth.user.id && row.status === 'pending' &&
          fresh(row.created_at))
        if (!verified) {
          const { data: fallback, error: fError } = await supabase.from('help')
            .select('sender_id, message, created_at').eq('id', eventId).maybeSingle()
          if (fError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
          verified = Boolean(fallback &&
            fallback.sender_id === auth.user.id &&
            String(fallback.message ?? '').startsWith('[Content report]') &&
            fresh(fallback.created_at))
          if (!verified && error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        }
        if (!verified) return json(403, { error: 'PERMISSION_DENIED' })
        const admins = await adminIds()
        if (!admins) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = admins
        title = 'New report'
        body = 'Open Calm Space to review the new report'
        channelId = 'admin_v2'
      } else if (event.type === 'report_update') {
        // Report par karwai -> reporter (Student/Peer/Expert jo
        // bhi ho). Sirf Admin karwai kar sakta hai. Age
        // updated_at se: woh column migration
        // 20261226_content_reports_updated_at.sql se aayega;
        // uske live hone se pehle yeh event 503 dega, galat
        // push kabhi nahi jayega.
        const { data: actor, error: actorError } = await supabase.from('profiles')
          .select('type').eq('id', auth.user.id).maybeSingle()
        if (actorError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!actor || String(actor.type) !== 'ADMIN') {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        const { data: row, error } = await supabase.from('content_reports')
          .select('reporter_id, status, updated_at').eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        const titles: Record<string, string> = {
          reviewed: 'Your report was reviewed',
          actioned: 'Action taken on your report',
          dismissed: 'Your report was closed',
        }
        const statusTitle = row ? titles[String(row.status)] : undefined
        if (!row || !statusTitle || !fresh(row.updated_at)) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        recipientIds = row.reporter_id === auth.user.id ? [] : [row.reporter_id]
        title = statusTitle
        body = 'Open Calm Space to see the update'
        channelId = 'general_v2'
      } else if (event.type === 'new_user') {
        // Naya user register -> Admin. Actor khud naya user hai;
        // umar auth account ke created_at se pakki hoti hai
        // (profiles mein created_at code se pakka nahi hai).
        // Registration hamesha STUDENT banti hai.
        if (eventId !== auth.user.id) return json(403, { error: 'PERMISSION_DENIED' })
        const { data: profile, error } = await supabase.from('profiles')
          .select('type').eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!profile || String(profile.type) !== 'STUDENT') {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        const { data: account, error: accountError } =
          await supabase.auth.admin.getUserById(eventId)
        if (accountError || !account?.user) {
          return json(503, { error: 'SERVICE_UNAVAILABLE' })
        }
        if (!fresh(account.user.created_at)) {
          return json(403, { error: 'PERMISSION_DENIED' })
        }
        const admins = await adminIds()
        if (!admins) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        recipientIds = admins
        title = 'New user registered'
        body = 'Open Calm Space to see the new user'
        channelId = 'admin_v2'
      } else {
        // Booking: recipient table ke hisaab se status + actor se
        // banta hai, sirf "dusra wala" nahi:
        //   book (pending)      -> Peer/Expert (expert_id)
        //   approve/reject      -> Student (student_id)
        //   cancel (cancelled)  -> Peer/Expert (expert_id);
        //     student ya Admin cancel kare tabhi. Expert/Peer
        //     ka cancel asal mein 'rejected' status hai, woh
        //     upar wale niyam se Student ko jaata hai.
        //   complete            -> Student (student_id)
        const { data: row, error } = await supabase.from('book_request')
          .select('student_id, expert_id, status, updated_at, created_at')
          .eq('id', eventId).maybeSingle()
        if (error) return json(503, { error: 'SERVICE_UNAVAILABLE' })
        if (!row) return json(403, { error: 'PERMISSION_DENIED' })
        const stamp = row.updated_at ?? row.created_at
        if (!fresh(stamp)) return json(403, { error: 'PERMISSION_DENIED' })
        const status = String(row.status).toLowerCase()
        const actorIsStudent = row.student_id === auth.user.id
        const actorIsExpert = row.expert_id === auth.user.id
        if (status === 'pending') {
          if (!actorIsStudent) return json(403, { error: 'PERMISSION_DENIED' })
          recipientIds = [row.expert_id]
          title = 'New session request'
        } else if (status === 'approved' || status === 'rejected' ||
                   status === 'complete' || status === 'completed') {
          if (!actorIsExpert) return json(403, { error: 'PERMISSION_DENIED' })
          recipientIds = [row.student_id]
          title = status === 'approved' ? 'Session approved'
            : status === 'rejected' ? 'Session update'
            : 'Session completed'
        } else if (status === 'cancelled' || status === 'canceled') {
          if (!actorIsStudent) {
            const { data: actor, error: actorError } = await supabase.from('profiles')
              .select('type').eq('id', auth.user.id).maybeSingle()
            if (actorError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
            if (!actor || String(actor.type) !== 'ADMIN') {
              return json(403, { error: 'PERMISSION_DENIED' })
            }
          }
          recipientIds = [row.expert_id]
          title = 'Session cancelled'
        } else {
          return json(400, { error: 'INVALID_REQUEST' })
        }
        recipientIds = recipientIds.filter(id => id && id !== auth.user.id)
        body = 'Open Calm Space to see your session'
        channelId = 'bookings_v2'
      }
      // Ek row + ek title par ek hi push: dobara wahi call
      // (retry/double-tap) dusra notification nahi bhejegi.
      // Dedupe sirf push accept hone par kharch hota hai: pehli
      // koshish token/provider par ruk jaaye to dobara koshish
      // band-app notification bhej sake. Pehle pehli fail koshish
      // hi 15 minute ke liye raasta band kar deti thi.
      const eventDedupeKey = `${event.type}:${eventId}:${title}`
      if (firstPushForMessage.has(eventDedupeKey)) {
        return json(200, { success: true, status: 'duplicate_suppressed' })
      }
      if (!recipientIds.length) return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' })
      const { data: tokenRows, error: dbError } = await supabase.from('push_tokens')
        .select('push_token').in('user_id', recipientIds).in('platform', ['android', 'fcm']).limit(1000)
      if (dbError) return json(503, { error: 'SERVICE_UNAVAILABLE' })
      const fcmTokens = [...new Set((tokenRows ?? [])
        .map((row: { push_token: unknown }) => row.push_token)
        .filter(isFcmToken))]
      if (!fcmTokens.length) { console.log('send-push message: no_tokens'); return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' }) }
      const result = await sendFcm(fcmAccount, fcmTokens, {
        title, body, channelId,
        data: { type: String(event.type), id: eventId },
        // Icon badge sirf announcement/community post par
        // (har nayi cheez = 1); booking/help/SOS/report/
        // report_update/new_user par badgeCount 0, payload
        // mein notification_count aayega hi nahi.
        badgeCount: badgeCountForPush(event.type, 1),
      })
      if (!result) { console.log('send-push message: provider_failed'); return json(502, { error: 'PUSH_PROVIDER_FAILED' }) }
      if (result.deadTokens.length) {
        await supabase.from('push_tokens').delete().in('push_token', result.deadTokens)
      }
      if (!result.accepted) return json(502, { error: 'PUSH_PROVIDER_REJECTED' })
      firstPushForMessage.mark(eventDedupeKey)
      return json(200, { success: true, status: 'accepted', ticketCount: result.accepted })
    }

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
    // Replaying the same message id must not re-notify the recipient,
    // lekin dedupe sirf accept hone par kharch hota hai (upar dekho).
    if (firstPushForMessage.has(notification.messageId as string)) {
      return json(200, { success: true, status: 'duplicate_suppressed' })
    }

    const { data: tokenRows, error: dbError } = await supabase
      .from('push_tokens')
      .select('push_token')
      .eq('user_id', userIds[0])
      .in('platform', ['android', 'fcm'])
      .limit(20)
    if (dbError) return json(503, { error: 'SERVICE_UNAVAILABLE' })

    const fcmTokens = [...new Set((tokenRows ?? [])
      .map((row: { push_token: unknown }) => row.push_token)
      .filter(isFcmToken))]
    if (!fcmTokens.length) { console.log('send-push message: no_tokens'); return json(200, { success: true, message: 'NO_REGISTERED_TOKENS' }) }

    // Message ka content kabhi nahi, sirf bhejne wale ka naam.
    // Naam client se nahi, server par sender ki profile se aata
    // hai; naam na mile to purana fixed text hi jayega.
    const { data: senderProfile } = await supabase.from('profiles')
      .select('name').eq('id', auth.user.id).maybeSingle()
    const senderName = typeof senderProfile?.name === 'string'
      ? senderProfile.name.trim().replace(/\s+/g, ' ').slice(0, 60)
      : ''
    // Band app mein icon number yahi se sahi rahega: recipient
    // ke bina padhe message kitne hain (ye naya wala mila kar).
    // Ginti na mile to 1; push is wajah se rukna nahi chahiye.
    const { count: unreadCount } = await supabase.from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('receiver_id', userIds[0])
      .eq('is_read', false)
    const result = await sendFcm(fcmAccount, fcmTokens, {
      title: senderName || 'New message',
      body: 'Sent you a message',
      channelId: 'messages',
      data: { type: 'message', senderId: auth.user.id },
      badgeCount: badgeCountForPush('message', unreadCount ?? 1),
    })
    if (!result) { console.log('send-push message: provider_failed'); return json(502, { error: 'PUSH_PROVIDER_FAILED' }) }
    if (result.deadTokens.length) {
      await supabase.from('push_tokens').delete().in('push_token', result.deadTokens)
    }
    console.log(`send-push message: accepted=${result.accepted} failed=${result.failed} dead=${result.deadTokens.length}`)
    if (!result.accepted) return json(502, { error: 'PUSH_PROVIDER_REJECTED' })
    firstPushForMessage.mark(notification.messageId as string)
    return json(200, { success: true, status: 'accepted', ticketCount: result.accepted })
  } catch {
    console.error('send-push failed')
    return json(500, { error: 'INTERNAL_SERVER_ERROR' })
  }
})


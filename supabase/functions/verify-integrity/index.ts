// Play Integrity token server par verify karna.
//
// App token bhejta hai, ye function Google Play server se use decode
// karwakar verdict jaanchta hai. App khud verdict par bharosa nahi
// karta, aur ye function bhi app ko rokta nahi — sirf sachha verdict
// wapas deta hai. Rok lagani ho to kisi server-side action par lagegi.
//
// Live karne ke liye chahiye (docs/play-integrity-setup.md):
// 1. Play Console mein Google Cloud project link + Play Integrity API on.
// 2. Us project ka service account, uski JSON key Supabase secret
//    GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT mein.
// 3. app.json extra.playIntegrityCloudProjectNumber mein project number.
// Secret na ho to 501 not_configured, jhootha pass kabhi nahi.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import {
  JSON_HEADERS,
  bearerToken,
  createRateLimiter,
  readJsonBody,
} from '../_shared/guard.ts'

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

const PACKAGE_NAME =
  Deno.env.get('PLAY_INTEGRITY_PACKAGE_NAME') || 'com.calmspace.helpdeskapp'
// Token isse purana ho to replay mana jayega.
const MAX_TOKEN_AGE_MS = 10 * 60 * 1000
const limiter = createRateLimiter(30, 60 * 60 * 1000)

interface ServiceAccount {
  client_email: string
  private_key: string
  token_uri?: string
}

let cachedAccessToken: { value: string; expiresAt: number } | null = null

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const encodeJson = (value: Record<string, unknown>) =>
  base64Url(new TextEncoder().encode(JSON.stringify(value)))

/** Service account JWT (RS256) se Google OAuth access token. */
async function googleAccessToken(account: ServiceAccount): Promise<string | null> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value
  }
  const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token'
  const now = Math.floor(Date.now() / 1000)
  const unsigned =
    `${encodeJson({ alg: 'RS256', typ: 'JWT' })}.` +
    encodeJson({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/playintegrity',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    })

  const pem = account.private_key.replace(/\\n/g, '\n')
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')),
    (c) => c.charCodeAt(0),
  )
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned),
  )
  const assertion = `${unsigned}.${base64Url(new Uint8Array(signature))}`

  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  if (!response.ok) return null
  const data = await response.json().catch(() => null)
  if (!data?.access_token) return null
  cachedAccessToken = {
    value: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  }
  return cachedAccessToken.value
}

/** Caller asal logged-in user hai ya nahi (anon key se /auth/v1/user). */
async function callerUserId(req: Request): Promise<string | null> {
  const token = bearerToken(req)
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!token || !url || !anonKey) return null
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
  })
  if (!response.ok) return null
  const user = await response.json().catch(() => null)
  return typeof user?.id === 'string' ? user.id : null
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405)

  const rawAccount = Deno.env.get('GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT')
  if (!rawAccount) return json({ ok: false, error: 'not_configured' }, 501)
  let account: ServiceAccount
  try {
    account = JSON.parse(rawAccount)
    if (!account.client_email || !account.private_key) throw new Error('bad')
  } catch {
    return json({ ok: false, error: 'not_configured' }, 501)
  }

  const userId = await callerUserId(req)
  if (!userId) return json({ ok: false, error: 'unauthorized' }, 401)
  if (!limiter.allow(userId)) return json({ ok: false, error: 'rate_limited' }, 429)

  const parsed = await readJsonBody(req, 64 * 1024)
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, parsed.status)
  const token = typeof parsed.body.token === 'string' ? parsed.body.token : ''
  const requestHash =
    typeof parsed.body.requestHash === 'string' ? parsed.body.requestHash : ''
  if (!token || !requestHash) {
    return json({ ok: false, error: 'token_required' }, 400)
  }

  try {
    const accessToken = await googleAccessToken(account)
    if (!accessToken) return json({ ok: false, error: 'verification_failed' }, 502)

    const decode = await fetch(
      `https://playintegrity.googleapis.com/v1/${PACKAGE_NAME}:decodeIntegrityToken`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ integrityToken: token }),
      },
    )
    if (!decode.ok) return json({ ok: false, error: 'verification_failed' }, 502)
    const payload = (await decode.json().catch(() => null))?.tokenPayloadExternal
    if (!payload) return json({ ok: false, error: 'verification_failed' }, 502)

    // Token isi app, isi request aur abhi ka hona chahiye.
    const details = payload.requestDetails ?? {}
    const timestamp = Number(details.timestampMillis)
    if (
      details.requestPackageName !== PACKAGE_NAME ||
      details.requestHash !== requestHash ||
      !Number.isFinite(timestamp) ||
      Math.abs(Date.now() - timestamp) > MAX_TOKEN_AGE_MS
    ) {
      return json({ ok: false, error: 'token_mismatch' }, 400)
    }

    const appVerdict = payload.appIntegrity?.appRecognitionVerdict ?? null
    const deviceVerdict: string[] = Array.isArray(
      payload.deviceIntegrity?.deviceRecognitionVerdict,
    )
      ? payload.deviceIntegrity.deviceRecognitionVerdict
      : []
    const licensingVerdict = payload.accountDetails?.appLicensingVerdict ?? null
    const trusted =
      appVerdict === 'PLAY_RECOGNIZED' &&
      deviceVerdict.includes('MEETS_DEVICE_INTEGRITY')

    return json({ ok: true, trusted, appVerdict, deviceVerdict, licensingVerdict }, 200)
  } catch {
    return json({ ok: false, error: 'verification_failed' }, 502)
  }
})

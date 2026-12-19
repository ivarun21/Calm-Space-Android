// Play Integrity token server par verify karna.
//
// Deploy se pehle chahiye (Varun ki haan ke baad):
// 1. Play Console mein Google Cloud project link karo.
// 2. Us project mein Play Integrity API enable karo.
// 3. Service account banao, uski JSON key Supabase secret
//    GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT mein rakho.
// 4. Secret PLAY_INTEGRITY_PACKAGE_NAME = com.calmspace.helpdeskapp
// Tab tak function 501 deta hai, jhootha pass nahi deta.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { JSON_HEADERS, readJsonBody } from '../_shared/guard.ts'

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405)
  const serviceAccount = Deno.env.get('GOOGLE_PLAY_INTEGRITY_SERVICE_ACCOUNT')
  const packageName = Deno.env.get('PLAY_INTEGRITY_PACKAGE_NAME')
  if (!serviceAccount || !packageName) {
    return json({ ok: false, error: 'not_configured' }, 501)
  }
  const parsed = await readJsonBody(req, 64 * 1024)
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, parsed.status)
  const token = typeof parsed.body.token === 'string' ? parsed.body.token : ''
  if (!token) return json({ ok: false, error: 'token_required' }, 400)

  // Google OAuth (service account JWT) + decodeIntegrityToken call
  // yahan aayega jab credentials milenge. Verdict mein appIntegrity,
  // deviceIntegrity aur requestDetails.requestHash check hoga.
  return json({ ok: false, error: 'not_configured' }, 501)
})

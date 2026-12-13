import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' })

  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1]
  if (!token) return json(401, { error: 'UNAUTHORIZED' })

  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return json(503, { error: 'SERVICE_UNAVAILABLE' })

  try {
    const supabase = createClient(url, key)
    // Only the authenticated caller's own auth user may be deleted.
    const { data: auth, error: authError } = await supabase.auth.getUser(token)
    if (authError || !auth.user) return json(401, { error: 'UNAUTHORIZED' })

    const { error: deletionError } =
      await supabase.auth.admin.deleteUser(auth.user.id)

    if (deletionError) {
      console.error('delete-user-auth failed')
      return json(500, { error: 'ACCOUNT_DELETION_FAILED' })
    }

    // This confirms the auth user deletion only. Cascades and storage cleanup
    // must be verified independently against the deployed database.
    return json(200, { success: true, message: 'Authentication account deleted' })
  } catch {
    console.error('delete-user-auth unexpected failure')
    return json(500, { error: 'INTERNAL_SERVER_ERROR' })
  }
})

// Self-host OTA manifest.
//
// Bundle/assets GitHub Pages par rehte hain (ui-ux push se publish),
// lekin manifest yahan se jata hai. Wajah: GitHub Pages static hai,
// expo-protocol-version response header de hi nahi sakta, aur
// expo-updates bina us header ke manifest ko legacy keh kar reject
// kar deta hai — seedha Pages URL wale 2.0.6 APK par isiliye update
// kabhi aaya hi nahi. Ye function wahi Pages manifest header ke
// saath deta hai. Secret OTA_SIGNING_PRIVATE_KEY laga ho to manifest
// sign hokar jata hai (certificate wale APK verify karte hain), na
// ho to bina signature — 503 kabhi nahi. Private key sirf Supabase
// secret me hai — repo/GitHub me kabhi nahi.
//
// Deploy: supabase functions deploy ota-manifest --no-verify-jwt
// (manifest public hai; suraksha signature se aati hai, login se nahi.)
//
// Phone Updates toggle wala bandobast (Varun, 25 Dec 2026):
// toggle OFF wale phone ko update kabhi nahi aana chahiye. App
// khulte hi native check JS se pehle chal jata tha, isliye sirf
// app ke andar wala rule kaafi nahi tha — OFF phone par bhi
// update aa gaya. Ab phone apna code Expo-Extra-Params header
// me bhejta hai aur ye function manifest dene se pehle server
// se poochhta hai: toggle ON hai ya Update All se khula hai?
// Naa ho, ya server se pakka jawab na mile, to 204 (koi update
// nahi). Code hi na aaya ho to woh purana bundle hai jisme ye
// bandobast tha hi nahi; use ek baar manifest milta hai taaki
// naya bundle aakar code bhejna shuru kar de — uske baad har
// check code ke saath aata hai aur OFF pakka rukta hai.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"

const MANIFEST_URL = "https://ivarun21.github.io/Calm-Space-Android/manifest.json"
const KEY_ID = "main"
const ALG = "rsa-v1_5-sha256"

function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "")
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function base64(bytes: ArrayBuffer): string {
  let binary = ""
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

async function signManifest(manifest: string, privateKeyPem: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(manifest),
  )
  return `sig="${base64(signature)}", keyid="${KEY_ID}", alg="${ALG}"`
}

// Expo-Extra-Params header se phone ka code nikalo. Format
// structured-field dictionary hai, jaise:
// calm-device-code="123456" ya calm-device-code=123456
function phoneCodeFromRequest(req: Request): string | null {
  const header = req.headers.get("expo-extra-params") ?? ""
  const match = header.match(/calm-device-code="?([0-9]{6})"?/)
  return match ? match[1] : null
}

// Server se poochho ye update is phone ko milega ya nahi.
// Pakka "haan" (true) na mile to naa hi samjho.
async function updateAllowedForPhone(
  code: string,
  manifestId: string | undefined,
): Promise<boolean> {
  const supabaseUrl =
    Deno.env.get("SUPABASE_URL") ??
    "https://jkkpeutduevzuelhlxnk.supabase.co"
  // Edge env me anon key na mile to app wala public anon key:
  // pehle env na milne par toggle ON wale phone ko bhi 204
  // mil raha tha, update aata hi nahi tha (Varun, 25 Dec 2026).
  const anonKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SUPABASE_ANON_KEY") ??
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impra3BldXRkdWV2enVlbGhseG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTY3NjA5NTIsImV4cCI6MjA3MjMzNjk1Mn0.9sZACfdTC7dT8km8sSKFzPDFhD7M2RIYO3ueua7GfHU"
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/rpc/phone_update_allowed`,
      {
        method: "POST",
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${anonKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          p_device_code: code,
          p_manifest_id: manifestId ?? null,
        }),
      },
    )
    if (!res.ok) return false
    return (await res.json()) === true
  } catch {
    return false
  }
}

serve(async (req) => {
  if (req.method !== "GET") return new Response(null, { status: 405 })

  const privateKeyPem = Deno.env.get("OTA_SIGNING_PRIVATE_KEY")
  // Secret na ho to 503 kabhi nahi: purane APK jinka URL yahan
  // baked hai, unka update check 503 par fail ho jata tha. Ab
  // bina signature wala manifest seedha de do; jinke APK me
  // certificate nahi hai unka update chal jayega, certificate
  // wale ko naya APK lagega (wajah app me dikhegi).

  // Manifest exact bytes me sign hota hai — parse/re-serialize karne se
  // key order badal sakta hai aur phone signature reject kar dega.
  // Pages manifest 10 minute cache hota hai; cache-bust query se
  // push ke baad naya manifest hand-to-hand milta hai.
  const upstream = await fetch(`${MANIFEST_URL}?v=${Date.now()}`, {
    cache: "no-store",
  })
  if (!upstream.ok) return new Response(null, { status: 502 })
  const manifest = await upstream.text()

  let parsed: { id?: string; runtimeVersion?: string }
  try {
    parsed = JSON.parse(manifest)
  } catch {
    return new Response(null, { status: 502 })
  }

  // Dusre runtime wala phone, ya pehle se yahi update chal raha ho,
  // to koi update nahi (204 = no update, protocol ka tareeka).
  // 204 par bhi protocol header zaroori hai, warna phone use
  // invalid response samajh kar error dikhata hai.
  const noUpdate = () =>
    new Response(null, {
      status: 204,
      headers: {
        "expo-protocol-version": "1",
        "expo-sfv-version": "0",
        "cache-control": "no-store",
      },
    })
  const runtime = req.headers.get("expo-runtime-version")
  if (runtime && parsed.runtimeVersion && runtime !== parsed.runtimeVersion) {
    return noUpdate()
  }
  if (parsed.id && req.headers.get("expo-current-update-id") === parsed.id) {
    return noUpdate()
  }
  // Toggle OFF wale phone ko manifest hi mat do, warna native
  // check use download karke agle khulne par laga dega.
  const phoneCode = phoneCodeFromRequest(req)
  if (!phoneCode || !(await updateAllowedForPhone(phoneCode, parsed.id))) {
    return noUpdate()
  }

  const unsigned = () =>
    new Response(manifest, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "expo-protocol-version": "1",
        "expo-sfv-version": "0",
        "cache-control": "no-store",
      },
    })
  if (!privateKeyPem) return unsigned()

  // Secret laga ho par galat/adhoora ho to sign fail hoga; tab bhi
  // 503 kabhi nahi — bina signature manifest de do, warna phone par
  // "Update check failed" aata hai aur update kabhi nahi pahunchta.
  let signature: string
  try {
    signature = await signManifest(manifest, privateKeyPem)
  } catch {
    return unsigned()
  }
  const boundary = `calm-ota-${crypto.randomUUID()}`
  const body = [
    `--${boundary}`,
    'content-disposition: form-data; name="manifest"',
    "content-type: application/json",
    `expo-signature: ${signature}`,
    "",
    manifest,
    `--${boundary}`,
    'content-disposition: form-data; name="extensions"',
    "content-type: application/json",
    "",
    JSON.stringify({ assetRequestHeaders: {} }),
    `--${boundary}--`,
    "",
  ].join("\r\n")

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": `multipart/mixed; boundary=${boundary}`,
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "no-store",
    },
  })
})

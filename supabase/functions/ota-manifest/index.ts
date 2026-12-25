// Self-host OTA manifest (Varun, 25 Dec 2026).
// Bundle GitHub Pages par hai, manifest yahan se jata hai kyunki
// Pages expo-protocol-version header de nahi sakta.
// Toggle rule: sirf toggle ON phone ko manifest, OFF ko 204.
// Update All wala manifest sabko milega (server RPC decide karta hai).
// APK me code-signing certificate nahi hai, isliye signature
// kabhi mat lagao: signed manifest par phone update rok deta hai.
// Ye file jaan-boojh kar simple rakhi hai (koi template literal
// nahi) taaki dashboard editor se deploy karne par bhi na bigde.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const MANIFEST_URL =
  "https://ivarun21.github.io/Calm-Space-Android/manifest.json";
const SUPABASE_URL = "https://jkkpeutduevzuelhlxnk.supabase.co";
const ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Impra3BldXRkdWV2enVlbGhseG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTY3NjA5NTIsImV4cCI6MjA3MjMzNjk1Mn0.9sZACfdTC7dT8km8sSKFzPDFhD7M2RIYO3ueua7GfHU";

function noUpdate() {
  return new Response(null, {
    status: 204,
    headers: {
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "no-store",
    },
  });
}

function phoneCode(req) {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get("calm-device-code");
  if (fromQuery && /^[0-9]{6}$/.test(fromQuery)) return fromQuery;
  const header = req.headers.get("expo-extra-params") || "";
  const match = header.match(/calm-device-code="?([0-9]{6})"?/);
  return match ? match[1] : null;
}

async function allowed(code, manifestId) {
  try {
    const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/phone_update_allowed", {
      method: "POST",
      headers: {
        apikey: ANON_KEY,
        authorization: "Bearer " + ANON_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        p_device_code: code,
        p_manifest_id: manifestId || null,
      }),
    });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch (e) {
    return false;
  }
}

serve(async (req) => {
  if (req.method !== "GET") return new Response(null, { status: 405 });
  const url = new URL(req.url);
  if (url.searchParams.get("health") === "1") {
    return new Response(JSON.stringify({ ok: true, fn: "ota-manifest" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  const upstream = await fetch(MANIFEST_URL + "?v=" + Date.now(), {
    cache: "no-store",
  });
  if (!upstream.ok) return noUpdate();
  const manifest = await upstream.text();
  let parsed;
  try {
    parsed = JSON.parse(manifest);
  } catch (e) {
    return noUpdate();
  }
  const runtime = req.headers.get("expo-runtime-version");
  if (runtime && parsed.runtimeVersion && runtime !== parsed.runtimeVersion) {
    return noUpdate();
  }
  if (parsed.id && req.headers.get("expo-current-update-id") === parsed.id) {
    return noUpdate();
  }
  const code = phoneCode(req);
  if (!code) return noUpdate();
  if (!(await allowed(code, parsed.id))) return noUpdate();
  return new Response(manifest, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "no-store",
    },
  });
});

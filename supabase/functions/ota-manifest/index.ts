// Self-host OTA manifest (Varun, 25 Dec 2026).
// Bundle GitHub Pages par hai, manifest yahan se jata hai kyunki
// Pages expo-protocol-version header de nahi sakta.
// Varun ka order (25 Dec 2026): OTA sab phone me jaye, toggle
// check abhi hata do, toggle wala baad me theek karenge.
// Phone Updates system app me waise hi rehta hai, sirf yahan
// aur app me update rokne wala gate hata hai.
// APK me code-signing certificate nahi hai, isliye signature
// kabhi mat lagao: signed manifest par phone update rok deta hai.
// Ye file jaan-boojh kar simple rakhi hai (koi template literal
// nahi) taaki dashboard editor se deploy karne par bhi na bigde.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const MANIFEST_URL =
  "https://ivarun21.github.io/Calm-Space-Android/manifest.json";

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

serve(async (req) => {
  if (req.method !== "GET") return new Response(null, { status: 405 });
  const url = new URL(req.url);
  if (url.searchParams.get("health") === "1") {
    return new Response(
      JSON.stringify({ ok: true, fn: "ota-manifest", mode: "all" }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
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

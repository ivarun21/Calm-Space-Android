// OTA manifest (Varun, 25 Dec 2026 — purana hata kar naya).
// Bundle GitHub Pages par hai. Manifest yahan se jata hai kyunki
// Pages static hai aur expo-protocol-version header de nahi
// sakta; bina us header ke phone manifest reject kar deta hai.
// Koi toggle, phone code ya select wala chakkar nahi: jo phone
// maange, use latest manifest milega. APK me signing certificate
// nahi hai, isliye signature kabhi mat lagao.
// Ye file jaan-boojh kar simple hai (koi template literal nahi)
// taaki dashboard editor se deploy karne par bhi na bigde.
// Deploy: dashboard me ye file paste karke Deploy, Verify JWT OFF.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const MANIFEST_URL =
  "https://ivarun21.github.io/Calm-Space-Android/manifest.json";

// Aakhri sahi manifest yaad rakho: Pages ek pal fail ho jaye to
// bhi phone ko wahi milta rahe, khaali jawab nahi.
let lastGood = "";
let lastGoodId = "";

function reply(status, body, reason) {
  const headers = {
    "expo-protocol-version": "1",
    "expo-sfv-version": "0",
    "cache-control": "no-store",
    "x-calm-ota": reason,
  };
  if (body) headers["content-type"] = "application/json";
  return new Response(body, { status: status, headers: headers });
}

async function fetchManifest() {
  const urls = [MANIFEST_URL + "?v=" + Date.now(), MANIFEST_URL];
  let error = "";
  for (let i = 0; i < urls.length; i++) {
    try {
      const res = await fetch(urls[i], {
        headers: { "accept": "application/json" },
      });
      if (!res.ok) { error = "upstream-" + res.status; continue; }
      const text = await res.text();
      const parsed = JSON.parse(text);
      if (!parsed || !parsed.id || !parsed.launchAsset) {
        error = "upstream-bad-manifest";
        continue;
      }
      lastGood = text;
      lastGoodId = parsed.id;
      return { text: text, parsed: parsed, error: "" };
    } catch (e) {
      error = "upstream-error";
    }
  }
  if (lastGood) {
    return { text: lastGood, parsed: JSON.parse(lastGood), error: error };
  }
  return { text: "", parsed: null, error: error || "upstream-failed" };
}

serve(async (req) => {
  if (req.method !== "GET") return new Response(null, { status: 405 });
  const url = new URL(req.url);
  if (url.searchParams.get("health") === "1") {
    return new Response(
      JSON.stringify({ ok: true, fn: "ota-manifest", mode: "all", v: 3, lastGoodId: lastGoodId }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  const got = await fetchManifest();
  if (url.searchParams.get("debug") === "1") {
    return new Response(
      JSON.stringify({
        ok: !!got.text,
        error: got.error,
        manifestId: got.parsed ? got.parsed.id : "",
        runtimeVersion: got.parsed ? got.parsed.runtimeVersion : "",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }
  if (!got.text || !got.parsed) return reply(204, null, got.error);
  const runtime = req.headers.get("expo-runtime-version");
  if (runtime && got.parsed.runtimeVersion &&
      runtime !== got.parsed.runtimeVersion) {
    return reply(204, null, "runtime-mismatch");
  }
  if (req.headers.get("expo-current-update-id") === got.parsed.id) {
    return reply(204, null, "already-latest");
  }
  return reply(200, got.text, "manifest");
});

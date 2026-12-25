// Self-host OTA manifest (Varun, 25 Dec 2026).
// Bundle GitHub Pages par hai, manifest yahan se jata hai kyunki
// Pages expo-protocol-version header de nahi sakta.
// Varun ka order (25 Dec 2026): OTA sab phone me jaye, GitHub par
// kuch bhi push ho to kareeb 1.5 minute me har phone update ho
// jaye. Toggle system app me save rehta hai, baad me implement
// karenge, abhi woh update nahi rokta.
// APK me code-signing certificate nahi hai, isliye signature
// kabhi mat lagao: signed manifest par phone update rok deta hai.
// Ye file jaan-boojh kar simple rakhi hai (koi template literal
// nahi) taaki dashboard editor se deploy karne par bhi na bigde.
//
// 25 Dec shaam wala fail: Pages par manifest sahi tha lekin ye
// function sabko 204 de raha tha, isliye kai phone par update
// check failed aaya aur update aaya hi nahi. Isliye ab upstream
// fetch do tareeke se try hota hai, aakhri sahi manifest memory
// me rakha jata hai, aur ?debug=1 par asli wajah dikhti hai taaki
// fail chup-chaap kabhi na rahe.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const MANIFEST_URL =
  "https://ivarun21.github.io/Calm-Space-Android/manifest.json";

// Aakhri sahi manifest: upstream ek baar fail ho jaye to bhi
// phone ko purana sahi update milta rahe, 204 nahi.
let lastGoodManifest = "";
let lastGoodId = "";

function noUpdate(reason) {
  return new Response(null, {
    status: 204,
    headers: {
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "no-store",
      "x-calm-ota": reason || "no-update",
    },
  });
}

function manifestResponse(manifest) {
  return new Response(manifest, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "expo-protocol-version": "1",
      "expo-sfv-version": "0",
      "cache-control": "no-store",
      "x-calm-ota": "manifest",
    },
  });
}

// Pages se manifest lao. Pehle cache-bust wala URL, phir seedha
// URL. Deno fetch me cache option mat do, woh yahan bharosa
// wala nahi hai.
async function fetchManifest() {
  const urls = [MANIFEST_URL + "?v=" + Date.now(), MANIFEST_URL];
  let lastError = "";
  for (let i = 0; i < urls.length; i++) {
    try {
      const res = await fetch(urls[i], {
        headers: {
          "accept": "application/json",
          "user-agent": "CalmSpace-OTA/1.0",
        },
      });
      if (!res.ok) {
        lastError = "upstream-" + res.status;
        continue;
      }
      const text = await res.text();
      const parsed = JSON.parse(text);
      if (!parsed || !parsed.id || !parsed.launchAsset) {
        lastError = "upstream-bad-manifest";
        continue;
      }
      lastGoodManifest = text;
      lastGoodId = parsed.id;
      return { manifest: text, parsed: parsed, error: "" };
    } catch (e) {
      lastError = "upstream-error-" + (e && e.name ? e.name : "unknown");
    }
  }
  if (lastGoodManifest) {
    try {
      return {
        manifest: lastGoodManifest,
        parsed: JSON.parse(lastGoodManifest),
        error: lastError,
      };
    } catch (e) {
      // Memory wala bhi bigda ho to neeche 204 jayega.
    }
  }
  return { manifest: "", parsed: null, error: lastError || "upstream-failed" };
}

serve(async (req) => {
  if (req.method !== "GET") return new Response(null, { status: 405 });
  const url = new URL(req.url);
  if (url.searchParams.get("health") === "1") {
    return new Response(
      JSON.stringify({
        ok: true,
        fn: "ota-manifest",
        mode: "all",
        v: 2,
        lastGoodId: lastGoodId,
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
  }
  const got = await fetchManifest();
  if (url.searchParams.get("debug") === "1") {
    return new Response(
      JSON.stringify({
        ok: !!got.manifest,
        error: got.error,
        manifestId: got.parsed ? got.parsed.id : "",
        runtimeVersion: got.parsed ? got.parsed.runtimeVersion : "",
      }),
      {
        status: 200,
        headers: { "content-type": "application/json" },
      },
    );
  }
  if (!got.manifest || !got.parsed) return noUpdate(got.error);
  const runtime = req.headers.get("expo-runtime-version");
  if (runtime && got.parsed.runtimeVersion &&
      runtime !== got.parsed.runtimeVersion) {
    return noUpdate("runtime-mismatch");
  }
  if (got.parsed.id &&
      req.headers.get("expo-current-update-id") === got.parsed.id) {
    return noUpdate("already-latest");
  }
  return manifestResponse(got.manifest);
});

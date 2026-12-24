'use strict';

// Self-host OTA manifest builder.
// `expo export` ke bundle/assets ko static site folder me rakhta hai aur
// expo-updates protocol wala manifest.json banata hai. Koi Expo/EAS
// server use nahi hota; GitHub Actions is folder ko GitHub Pages par
// publish karta hai aur phone wahi se background update leta hai.

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CONTENT_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  xml: 'application/xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  json: 'application/json',
  txt: 'text/plain',
};

function hashFile(file) {
  const bytes = fs.readFileSync(file);
  return {
    bytes,
    md5: crypto.createHash('md5').update(bytes).digest('hex'),
    sha256Base64Url: crypto
      .createHash('sha256')
      .update(bytes)
      .digest('base64url'),
  };
}

// Commit se stable UUID: naya commit = naya update id, wahi commit
// dobara publish ho to phone bekaar download nahi karta.
function updateIdFor(commit, runtimeVersion, bundleKey) {
  const hex = crypto
    .createHash('sha256')
    .update(`${commit}|${runtimeVersion}|android|${bundleKey}`)
    .digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

function safeJoin(root, relative) {
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) {
    throw new Error(`Export path bahar ja raha hai: ${relative}`);
  }
  return resolved;
}

function buildOtaSite({
  distDir,
  outDir,
  baseUrl,
  runtimeVersion,
  commit,
  expoClient = {},
  createdAt = new Date().toISOString(),
}) {
  if (!/^https:\/\//.test(baseUrl)) {
    throw new Error('OTA base URL https hona chahiye');
  }
  if (!runtimeVersion || !commit) {
    throw new Error('runtimeVersion aur commit dono chahiye');
  }
  const base = baseUrl.replace(/\/+$/, '');
  const metadata = JSON.parse(
    fs.readFileSync(path.join(distDir, 'metadata.json'), 'utf8'),
  );
  const android = metadata?.fileMetadata?.android;
  if (!android?.bundle || !Array.isArray(android.assets)) {
    throw new Error('metadata.json me android bundle/assets nahi mile');
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  const assetsOut = path.join(outDir, 'assets');
  fs.mkdirSync(assetsOut, { recursive: true });

  const copyAsset = (relative, ext) => {
    const source = safeJoin(distDir, relative);
    const { bytes, md5, sha256Base64Url } = hashFile(source);
    const fileName = ext ? `${md5}.${ext}` : md5;
    fs.writeFileSync(path.join(assetsOut, fileName), bytes);
    return { key: md5, hash: sha256Base64Url, url: `${base}/assets/${fileName}` };
  };

  const bundle = copyAsset(android.bundle, 'hbc');
  const assets = android.assets.map((asset) => {
    const ext = String(asset.ext || '').replace(/^\./, '').toLowerCase();
    const copied = copyAsset(asset.path, ext);
    return {
      hash: copied.hash,
      key: copied.key,
      contentType: CONTENT_TYPES[ext] || 'application/octet-stream',
      fileExtension: `.${ext}`,
      url: copied.url,
    };
  });

  const manifest = {
    id: updateIdFor(commit, runtimeVersion, bundle.key),
    createdAt,
    runtimeVersion,
    launchAsset: {
      hash: bundle.hash,
      key: bundle.key,
      contentType: 'application/javascript',
      url: bundle.url,
    },
    assets,
    metadata: { branch: 'ui-ux', commit },
    extra: { expoClient },
  };

  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(manifest),
  );
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
  fs.writeFileSync(
    path.join(outDir, 'index.html'),
    '<!doctype html><title>Calm Space updates</title><p>Calm Space update server.</p>\n',
  );
  return manifest;
}

// Purane assets bachao: Pages deploy poori site badal deta hai,
// aur phone ke paas cached purana manifest ho to uske asset 404
// ho jate the aur update download fail ho jata tha. Pichle
// manifest ke asset nayi site me bhi rakh do; naam content-hash
// hai isliye takraav nahi hota, aur har deploy pichla bachata
// hai isliye assets judte rehte hain.
async function preservePreviousAssets(outDir, baseUrl, fetchText, fetchFile) {
  const getText =
    fetchText ||
    ((url) => execFileSync('curl', ['-fsSL', '--max-time', '30', url], { encoding: 'utf8' }));
  const getFile =
    fetchFile ||
    ((url, dest) => execFileSync('curl', ['-fsSL', '--max-time', '120', '-o', dest, url]));
  let previous;
  try {
    previous = JSON.parse(getText(`${baseUrl.replace(/\/+$/, '')}/manifest.json`));
  } catch {
    console.log('OTA: pichla manifest nahi mila, purane asset nahi bache');
    return 0;
  }
  const assetsOut = path.join(outDir, 'assets');
  fs.mkdirSync(assetsOut, { recursive: true });
  let kept = 0;
  const items = [previous.launchAsset, ...(previous.assets || [])].filter(Boolean);
  // Saare purane asset ek saath utaro, ek-ek karke nahi: yahi
  // deri update ko secondon se minuteon me le jati thi.
  await Promise.all(items.map(async (item) => {
    if (!item.url) return;
    const fileName = path.basename(new URL(item.url).pathname);
    const dest = path.join(assetsOut, fileName);
    if (fs.existsSync(dest)) return;
    try {
      if (fetchFile) { getFile(item.url, dest); }
      else {
        const res = await fetch(item.url);
        if (!res.ok) throw new Error(String(res.status));
        fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
      }
      kept += 1;
    } catch {
      console.log(`OTA: purana asset nahi bacha ${fileName}`);
    }
  }));
  console.log(`OTA: purane asset bache ${kept}`);
  return kept;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, '');
    if (!key || argv[i + 1] === undefined) {
      throw new Error(`Galat argument: ${argv[i]}`);
    }
    args[key] = argv[i + 1];
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.resolve(__dirname, '..');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const expoClient = args.config
    ? JSON.parse(fs.readFileSync(args.config, 'utf8'))
    : app.expo;
  const manifest = buildOtaSite({
    distDir: path.resolve(args.dist || 'dist-ota'),
    outDir: path.resolve(args.out || 'ota-site'),
    baseUrl: args['base-url'] || 'https://ivarun21.github.io/Calm-Space-Android',
    runtimeVersion: args['runtime-version'] || app.expo.runtimeVersion,
    commit: args.commit || process.env.GITHUB_SHA || 'local',
    expoClient,
    createdAt: args['created-at'] || new Date().toISOString(),
  });
  await preservePreviousAssets(
    path.resolve(args.out || 'ota-site'),
    args['base-url'] || 'https://ivarun21.github.io/Calm-Space-Android',
  );
  console.log(
    `OTA manifest ready: ${manifest.id} runtime ${manifest.runtimeVersion} assets ${manifest.assets.length}`,
  );
}

if (require.main === module) {
  try {
    main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

module.exports = { buildOtaSite, updateIdFor, preservePreviousAssets };

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildOtaSite, updateIdFor } = require('../scripts/build-ota-manifest.cjs');

describe('self-host OTA manifest builder', () => {
  it('export se manifest banata hai: hash, key, URL, runtime sahi', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-ota-'));
    const dist = path.join(root, 'dist');
    const out = path.join(root, 'site');
    fs.mkdirSync(path.join(dist, '_expo/static/js/android'), { recursive: true });
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    const bundleBytes = Buffer.from('hermes-bundle-bytes');
    const assetBytes = Buffer.from('png-bytes');
    fs.writeFileSync(
      path.join(dist, '_expo/static/js/android/entry-abc.hbc'),
      bundleBytes,
    );
    const assetKey = crypto.createHash('md5').update(assetBytes).digest('hex');
    fs.writeFileSync(path.join(dist, 'assets', assetKey), assetBytes);
    fs.writeFileSync(
      path.join(dist, 'metadata.json'),
      JSON.stringify({
        version: 0,
        bundler: 'metro',
        fileMetadata: {
          android: {
            bundle: '_expo/static/js/android/entry-abc.hbc',
            assets: [{ path: `assets/${assetKey}`, ext: 'png' }],
          },
        },
      }),
    );

    const manifest = buildOtaSite({
      distDir: dist,
      outDir: out,
      baseUrl: 'https://ivarun21.github.io/Calm-Space-Android',
      runtimeVersion: '2.0.4',
      commit: 'abc123',
      expoClient: { name: 'Calm Space' },
      createdAt: '2026-12-24T00:00:00.000Z',
    });

    expect(manifest.runtimeVersion).toBe('2.0.4');
    expect(manifest.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(manifest.launchAsset.key).toBe(
      crypto.createHash('md5').update(bundleBytes).digest('hex'),
    );
    expect(manifest.launchAsset.hash).toBe(
      crypto.createHash('sha256').update(bundleBytes).digest('base64url'),
    );
    expect(manifest.launchAsset.url).toBe(
      `https://ivarun21.github.io/Calm-Space-Android/assets/${manifest.launchAsset.key}.hbc`,
    );
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.assets[0].key).toBe(assetKey);
    expect(manifest.assets[0].contentType).toBe('image/png');
    expect(manifest.assets[0].fileExtension).toBe('.png');
    expect(fs.existsSync(path.join(out, 'manifest.json'))).toBe(true);
    expect(
      fs.existsSync(path.join(out, 'assets', `${assetKey}.png`)),
    ).toBe(true);
    // Naya commit = naya update id, wahi commit = wahi id.
    expect(updateIdFor('abc123', '2.0.4', manifest.launchAsset.key)).toBe(manifest.id);
    expect(updateIdFor('def456', '2.0.4', manifest.launchAsset.key)).not.toBe(manifest.id);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('http base URL aur export ke bahar ka path rokta hai', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calm-ota-'));
    const dist = path.join(root, 'dist');
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(
      path.join(dist, 'metadata.json'),
      JSON.stringify({
        fileMetadata: { android: { bundle: '../bahar.hbc', assets: [] } },
      }),
    );
    expect(() =>
      buildOtaSite({
        distDir: dist,
        outDir: path.join(root, 'site'),
        baseUrl: 'http://example.com',
        runtimeVersion: '2.0.4',
        commit: 'abc123',
      }),
    ).toThrow('https');
    expect(() =>
      buildOtaSite({
        distDir: dist,
        outDir: path.join(root, 'site'),
        baseUrl: 'https://example.com',
        runtimeVersion: '2.0.4',
        commit: 'abc123',
      }),
    ).toThrow('bahar');
    fs.rmSync(root, { recursive: true, force: true });
  });
});

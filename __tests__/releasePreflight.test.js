const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

const fixture = () => ({
  app: {
    expo: {
      name: 'Calm Space',
      slug: 'calm-space',
      owner: 'example-team',
      android: { package: 'com.calmspace.helpdeskapp' },
      extra: { eas: { projectId: '346bfa06-6746-4ad2-8bd2-54bfed189daa' } },
      updates: { enabled: true, url: 'https://u.expo.dev/346bfa06-6746-4ad2-8bd2-54bfed189daa' },
      runtimeVersion: '1.0.1',
    },
  },
  eas: {
    cli: { appVersionSource: 'remote' },
    build: { production: { channel: 'production', android: { buildType: 'app-bundle' } } },
    submit: { production: { android: { track: 'internal' } } },
  },
  easignore: [
    '.env',
    '.env.*',
    '!.env.example',
    'google-service-account.json',
    'service-account*.json',
    '*.jks',
    '*.keystore',
    '*.p12',
    '*.key',
    '*.pem',
  ].join('\n'),
});

describe('Android release preflight configuration', () => {
  it('accepts internally consistent, secret-excluding AAB configuration', () => {
    expect(verifyAndroidRelease(fixture()).errors).toEqual([]);
  });

  it('blocks a mismatched Expo Update project ID', () => {
    const config = fixture();
    config.app.expo.updates.url = 'https://u.expo.dev/766744c8-deca-4ae4-b33e-04085a5d31b2';
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('does not match');
  });

  it('blocks APK builds or a Gradle override that produces the wrong artifact', () => {
    const config = fixture();
    config.eas.build.production.android.buildType = 'apk';
    config.eas.build.production.android.gradleCommand = ':app:assembleRelease';
    const errors = verifyAndroidRelease(config).errors.join(' ');
    expect(errors).toContain('AAB');
    expect(errors).toContain('gradleCommand');
  });

  it('blocks missing credential exclusions from EAS uploads', () => {
    const config = fixture();
    config.easignore = config.easignore.replace('*.jks\n', '');
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('*.jks');
  });

  it('refuses an unexpected Android package identifier', () => {
    const config = fixture();
    config.app.expo.android.package = 'com.example.other';
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('Android package');
  });
});

const { verifyAndroidRelease } = require('../scripts/check-android-release.cjs');

function fixture() {
  return {
    app: {
      expo: {
        android: { package: 'com.calmspace.helpdeskapp' },
        updates: { enabled: false },
        extra: { expoPushProjectId: '346bfa06-6746-4ad2-8bd2-54bfed189daa' },
      },
    },
    pkg: {
      dependencies: { expo: '~55.0.28', 'expo-router': '~55.0.17' },
    },
  };
}

describe('local Android Studio release preflight', () => {
  it('accepts a correct offline Gradle configuration', () => {
    expect(verifyAndroidRelease(fixture()).errors).toEqual([]);
  });

  it('blocks accidental changes to the Google Play application ID', () => {
    const config = fixture();
    config.app.expo.android.package = 'com.other.app';
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('applicationId');
  });

  it('blocks re-enabling cloud OTA updates accidentally', () => {
    const config = fixture();
    config.app.expo.updates.enabled = true;
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('Remote Expo Updates');
  });

  it('blocks removal of Expo SDK or Router required by the current app', () => {
    const config = fixture();
    delete config.pkg.dependencies['expo-router'];
    expect(verifyAndroidRelease(config).errors.join(' ')).toContain('Expo SDK and Expo Router');
  });

  it('warns about an invalid push project ID without blocking a local build', () => {
    const config = fixture();
    config.app.expo.extra.expoPushProjectId = 'not-a-uuid';
    const result = verifyAndroidRelease(config);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join(' ')).toContain('Push Service');
  });
});

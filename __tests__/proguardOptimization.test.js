const fs = require('fs');
const path = require('path');
const { useOptimizedDefaultRules, mergeProguardRules, MARKER } = require('../plugins/withProguardRules');

const root = path.resolve(__dirname, '..');

describe('release optimization rules', () => {
  it('switches the generated build to the optimized default R8 rules', () => {
    const gradle = 'proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"';
    expect(useOptimizedDefaultRules(gradle)).toContain('proguard-android-optimize.txt');
    expect(useOptimizedDefaultRules('no rules here')).toBe('no rules here');
  });

  it('merges repo rules idempotently', () => {
    const once = mergeProguardRules('# base\n', '-keep class a.** { *; }');
    const twice = mergeProguardRules(once, '-keep class a.** { *; }');
    expect(twice).toBe(once);
    expect(once).toContain(MARKER);
  });

  it('keeps JNI/reflection namespaces but no unused-library broad keeps', () => {
    const rules = fs.readFileSync(path.join(root, 'proguard-rules.pro'), 'utf8');
    for (const kept of ['com.facebook.react.**', 'expo.modules.**', 'com.swmansion.reanimated.**', 'com.shopify.reactnative.skia.**', 'com.facebook.hermes.**']) {
      expect(rules).toContain(kept);
    }
    expect(rules).not.toContain('-keep class com.google.firebase');
    expect(rules).not.toContain('reactnativecommunity.picker');
    expect(rules).not.toContain('reactnativecommunity.datetimepicker');
  });
});

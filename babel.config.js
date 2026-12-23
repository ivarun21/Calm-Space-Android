module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [
      'react-native-reanimated/plugin',
    ],
    env: {
      test: {
        // Jest runs CommonJS; turn lazy import() into require so module
        // mocks apply the same way Metro's lazy loading does on device.
        plugins: ['dynamic-import-node'],
      },
      production: {
        // Strip console.log/debug/info from the release JS bundle so no
        // private data can reach device logs. warn/error stay: the app
        // logger (lib/logger.ts) already sanitizes those in production.
        plugins: [['transform-remove-console', { exclude: ['error', 'warn'] }]],
      },
    },
  };
};

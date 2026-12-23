// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Tests and build scripts run in Node, not in the app.
    files: ['__tests__/**/*.{js,ts,tsx}', 'scripts/**/*.{js,cjs}', '*.config.js', 'babel.config.js', 'metro.config.js', 'jest.config.js'],
    languageOptions: {
      globals: {
        __dirname: 'readonly',
        __filename: 'readonly',
        module: 'writable',
        require: 'readonly',
        process: 'readonly',
        console: 'readonly',
        jest: 'readonly',
        describe: 'readonly',
        test: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
  },
  {
    ignores: ['dist/*', 'node_modules/*'],
    rules: {
      // Disable path resolution checks as we use TypeScript for this
      'import/no-unresolved': 'off',
      // Reduce noise from unused vars in development
      // Allow unescaped entities in JSX (common in React Native)
      'react/no-unescaped-entities': 'warn',
      // Relax some React hooks rules for development
      'react-hooks/exhaustive-deps': 'warn',
      // SDK 58 turned the React Compiler hook checks on as errors. The app
      // has long-standing patterns they flag; keep them visible as warnings
      // until each screen is reworked and phone-tested.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
]);

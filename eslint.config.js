// Lint for the page in web/: mostly here to catch a name that doesn't exist before a visitor does.
const browser = Object.fromEntries(`window document location history navigator localStorage console fetch
  URL URLSearchParams CustomEvent File Blob Response TextDecoder DecompressionStream Image CSS Intl matchMedia getComputedStyle addEventListener scrollTo scrollX scrollY
  setTimeout clearTimeout ResizeObserver`.split(/\s+/).map(n => [n, 'readonly']));

export default [
  {
    files: ['web/**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...browser, echarts: 'readonly' } },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
      'no-const-assign': 'error',
      'no-dupe-keys': 'error',
      'no-import-assign': 'error',
      'no-unreachable': 'error',
      'no-shadow-restricted-names': 'error',
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
    },
  },
  {
    files: ['tests/js/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'error' },
  },
];

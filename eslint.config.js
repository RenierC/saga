import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import convex from '@convex-dev/eslint-plugin'

// Web code uses the generated api and @convex/shared only.
const convexInternals = ['@convex/model/*', '**/convex/model/*', '@convex/providers/*', '**/convex/providers/*']
const features = ['activity', 'item', 'library', 'palette', 'settings']

// Colors come only from theme tokens (src/styles). Catches hex/functional colors and Tailwind palette names.
const rawColor = String.raw`#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(|\b(?:bg|text|border|fill|stroke|ring|from|to|via|outline|decoration|shadow)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|white|black)\b`
const noRawColors = [
  {
    selector: `Literal[value=/${rawColor}/]`,
    message: 'No raw colors: use a theme token utility (bg-surface, text-status-queued, …).',
  },
  { selector: `TemplateElement[value.raw=/${rawColor}/]`, message: 'No raw colors: use a theme token utility.' },
]

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'convex/_generated',
      'src/components/ui',
      'test-results',
      'playwright-report',
      '.saga-e2e/**',
      '.convex',
      '.saga-data',
      '.claude',
      'docs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['e2e/**/*.ts', 'scripts/**/*.ts', 'cli/**/*.ts'],
    languageOptions: { parserOptions: { project: ['tsconfig.node.json'] } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'convex/**/*.ts'],
    languageOptions: { parserOptions: { projectService: true } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-restricted-syntax': ['error', ...noRawColors],
    },
  },
  { files: ['src/components/ui/**'], rules: { 'no-restricted-syntax': 'off' } },
  // Web may not import convex internals (only generated api, shared, and types).
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: convexInternals,
              message: 'UI may not import Convex internals; use the generated api or @convex/shared.',
            },
          ],
        },
      ],
    },
  },
  // features do not import other features
  ...features.map((feature) => ({
    files: [`src/features/${feature}/**/*.{ts,tsx}`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: convexInternals,
              message: 'UI may not import Convex internals.',
            },
            {
              group: features
                .filter((f) => f !== feature)
                .flatMap((f) => [`@/features/${f}`, `@/features/${f}/*`, `**/features/${f}`, `**/features/${f}/*`]),
              message: 'Features do not import other features; move shared code to components/ or lib/.',
            },
          ],
        },
      ],
    },
  })),
  // providers are independent of each other and of the database
  {
    files: ['convex/providers/*.ts'],
    ignores: ['convex/providers/index.ts', 'convex/providers/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                './cinemeta',
                './tvmaze',
                './kitsu',
                './steam',
                './wikidata',
                './openLibrary',
                './games',
                './animeGuide',
                '../model/*',
                '../_generated/*',
              ],
              message: 'Providers import only ./types and ./util.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['convex/**/*.ts'],
    ignores: ['convex/_generated/**', 'convex/**/*.test.ts'],
    plugins: { '@convex-dev': convex },
    rules: Object.fromEntries(
      Object.keys(convex.rules ?? {})
        .filter((r) => r !== 'require-access-control')
        .map((r) => [`@convex-dev/${r}`, 'error']),
    ), // single user: no per-user access control
  },
)

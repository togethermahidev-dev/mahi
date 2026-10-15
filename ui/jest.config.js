/**
 * Minimal ts-jest harness scoped to PURE logic tests only.
 *
 * We deliberately avoid `jest-expo` / a React Native test environment: these
 * tests exercise pure functions (no rendering, no native modules), so a plain
 * node environment compiled through ts-jest is faster and far less brittle.
 *
 * Only `*.test.ts` files are picked up. `.tsx` component tests are intentionally
 * out of scope here.
 */
/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Only pure .ts tests — never .tsx (which would pull in RN rendering).
  testMatch: ['**/__tests__/**/*.test.ts', '**/*.test.ts'],
  // Jest's root is ui/, so agents' worktree copies (repo-root .claude/worktrees) are never
  // scanned from here, and a worktree's own ui/ runs its tests normally.
  testPathIgnorePatterns: ['/node_modules/'],
  // Mirror the tsconfig `@/*` -> `./src/*` path alias so type-only imports
  // (and any value imports) resolve under ts-jest.
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // A native module the node harness can't load: node's own randomUUID stands in.
    '^expo-crypto$': '<rootDir>/src/test/expoCryptoStub.ts',
  },
  // Type-only imports (e.g. `import type { Database }`) are erased and we
  // don't want full type-checking to slow the suite or fail on unrelated app
  // type issues: ts-jest transpiles per-file because tsconfig.json sets
  // `isolatedModules: true`.
  transform: {
    '^.+\\.ts$': 'ts-jest',
  },
};

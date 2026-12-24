import { defineNodeConfig } from '@pyreon/vitest-config'

export default defineNodeConfig({
  category: 'fundamentals',
  environment: 'happy-dom',
  // The native-compiler plugin (`src/native-plugin/`) is tooling that runs in Node, not library code. Its emit is verified
  // by behaviour in the @pyreon/native-compiler suite (the golden corpus plus the permissions specs), which owns the swiftc
  // and kotlinc lanes — the same arrangement @pyreon/http and @pyreon/charts document.
  coverageExclude: ['src/native-plugin.ts', 'src/native-plugin/**'],
  coverageThresholds: { statements: 99, branches: 98, functions: 99, lines: 99 },
  // `--expose-gc`: reset-scope.test.ts proves that a sign-out reaches what outlives the object it was made with.
  overrides: { test: { execArgv: ['--expose-gc'] } },
})

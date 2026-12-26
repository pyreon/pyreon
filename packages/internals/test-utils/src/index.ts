// Components
export { BaseComponent, ThemeCapture } from './components'
// Context helpers
export type { TestThemeOptions } from './context'
export { buildThemeContextMap, withThemeContext } from './context'
// DOM query helpers (typed replacement for `querySelector(...) as HTMLXxxElement`)
export { query, queryAll, queryOptional } from './dom-query'
// happy-dom spec-parity guard: swallow the non-spec deferred `hashchange`
// echoes happy-dom queues for history.pushState/replaceState — install from
// any package's setupFiles whose happy-dom tests drive a real router.
// setupFiles MUST import the SUBPATH `@pyreon/test-utils/happy-dom-hashchange-guard`
// (zero framework imports), NOT this barrel — the barrel pulls @pyreon/core +
// @pyreon/reactivity (src instances) into every test file's setup context,
// which trips the duplicate-instance singleton sentinel in any test that
// bundles + evaluates built lib/ output (router's treeshake specs).
export type { ComplexityOptions, ComplexityResult } from './complexity'
export { cpuClock, expectSubQuadratic, measureComplexity } from './complexity'
// Load-immune linearity proofs: count regex executions + string-method calls.
export type { StringOpsTrace } from './string-ops'
export { COUNTED_STRING_METHODS, countStringOps } from './string-ops'

export { expectCleanUpdate } from './clean-update'

export type { FollowCase, FollowCases, NotCompared, PropForm, SweepOptions } from './follow-rows'
export { expectFollows, followRows } from './follow-rows'

export { installHappyDomHashchangeEchoGuard } from './happy-dom-hashchange-guard'
// Framework-internal accessors (typed escape hatch for white-box tests)
export { accessInternal, callInternal } from './internals'
// vi.mock adapter helpers (typed wrappers for external lib callback shapes)
export { mockAdapter, mockAdapters } from './mock-adapter'
// Mock factories
export type { TestConfigOverrides } from './mocks'
export { initTestConfig, mockCss, mockStyled } from './mocks'
// Mount-and-mutate helpers (require happy-dom)
export type { MountAndExpectOnceResult, MountReactiveResult } from './mount-reactive'
export { mountAndExpectOnce, mountReactive } from './mount-reactive'
// Render helpers
export { getComputedTheme, renderProps, resolveRocketstyle } from './render'
// The attribute names of the HTML and SVG standards
export { CAMEL_CASE_SPELLING, HTML_ATTRIBUTE_VALUES, HTML_ATTRIBUTES, SVG_ATTRIBUTES } from './standard-attributes'

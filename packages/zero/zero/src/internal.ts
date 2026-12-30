// ─── @pyreon/zero/internal ──────────────────────────────────────────────────
//
// INTERNAL ENTRY — NOT PUBLIC API. Nothing exported here carries a semver
// promise: any name can change or disappear in any release. Application code
// must not import it. See "What counts as public API" on the stability page
// (docs/src/content/docs/stability-and-direction.md).
//
// Client-safe (no `node:*` reachable — locked by
// scripts/check-client-bundle-node-imports.ts): code zero's Vite plugin
// GENERATES imports from here in both the server and the browser graph. The
// plugin and this runtime ship in the same package version, so the generated
// imports always match. Node-only internals live in
// `@pyreon/zero/internal-server`.
//
// What lives here:
//   - plugin-generated-code helpers: `_defineActionWithId`, `_actionStub`
//     (the `defineAction` rewrite), `_registerActionModules`,
//     `_registerActionRoutes` (the route-middleware module),
//     `_registerI18nConfig`, `_LocaleRoot` and `_errorPage` (the routes module)
//   - cross-module internals: `_getAction`, `_resolveAction`, `_isKnownAction`,
//     `_actionDeclaringRoute`, `_setActionSnapshotReader`
//   - test-reset helpers: `_resetActions`, `_resetSubmissions`,
//     `_resetInitThemeForTests`, `_resetRateLimitWarning`
//   - the action protocol shared by `<Form>`, the action endpoint and the
//     page-form middleware: `ACTION_QUERY_PARAM`, `ENHANCED_ACTION_HEADER`,
//     `ACTION_REDIRECT_HEADER`, `formActionSearch`, `resolveActionOptions`,
//     `checkActionOrigin`, `readActionPayload`, `runActionHandler` (+ types)
//   - client-safe helpers exported for their unit tests: `toRfc822`,
//     `matchLocale`, `validateLocale`, `islandsOnlyNavigation`,
//     `buildHydrationReport`
//   - the code-generation helpers (`jsIdentifier` / `identifierPart`:
//     user-controlled names → binding names; `jsStringLiteral`: strings →
//     literals; `RESERVED_BINDING_WORDS`), exported for zero-content's parity
//     test against its own copy (zero-content imports no zero internals)

export {
  _actionDeclaringRoute,
  _actionStub,
  _defineActionWithId,
  _getAction,
  _isKnownAction,
  _registerActionModules,
  _registerActionRoutes,
  _resetActions,
  _resolveAction,
  ACTION_REDIRECT_HEADER,
  checkActionOrigin,
  readActionPayload,
  resolveActionOptions,
  runActionHandler,
} from './actions-core'
export type { ActionOutcome, ActionPayload, ResolvedActionOptions } from './actions-core'
export {
  _resetSubmissions,
  _setActionSnapshotReader,
  ACTION_QUERY_PARAM,
  ENHANCED_ACTION_HEADER,
  formActionSearch,
} from './form'
export type { ActionSnapshot, EnhancedActionResponse } from './form'
export { buildHydrationReport } from './hydration-report'
export { matchLocale, validateLocale } from './i18n-locale-guards'
export { _registerI18nConfig } from './i18n-routing-state'
export { LocaleRoot as _LocaleRoot } from './locale-root'
export { _resetRateLimitWarning } from './rate-limit-state'
export { _errorPage } from './route-error-page'
export { _appResolve } from './app-settings'
export { islandsOnlyNavigation } from './islands-navigation'
export { toRfc822 } from './seo-rss'
export { identifierPart, jsIdentifier, jsStringLiteral, RESERVED_BINDING_WORDS } from './codegen-literal'
export { _resetInitThemeForTests } from './color-mode-state'

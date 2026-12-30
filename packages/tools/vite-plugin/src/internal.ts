/**
 * `@pyreon/vite-plugin/internal` — INTERNAL entry, NOT public API.
 *
 * Nothing here carries a semver promise: any export may change or disappear
 * in any release (see "What counts as public API" on the stability page,
 * docs/src/content/docs/stability-and-direction.md). Application code must not
 * import from this subpath.
 *
 * It holds the plugin's `_`-prefixed helpers that the package's own tests (and
 * sibling Pyreon packages) exercise directly: the compat alias tables and
 * resolution checks, the truthy-env parser, the dev-server SSR request
 * handler, and the line/column mapping. It also holds the un-prefixed test
 * seams: the LPIH auto-bridge helpers, the `@pyreon/*`-file check behind
 * the SSR `NODE_ENV` fold, and the build step of a Solid app for the tests of
 * `@pyreon/solid-compat`.
 */

export {
  _compatAliasTable,
  _getCompatTarget,
  _isPyreonWorkspaceFile,
  _isUnaliasedFrameworkImport,
  _unaliasedImportWarning,
} from './compat-aliases'
export { _handleSsrRequest, _requestUrlFromTarget } from './dev-ssr'
export { _isTruthyEnv } from './env'
export { installedPyreonPackages } from './installed-packages'
export { loaderCalls } from './island-calls'
export { _computeLineStarts, _offsetToLineCol } from './line-col'
export {
  buildLpihClientScript,
  registerLpihMiddleware,
  resolveLpihCachePath,
  writeLpihCacheFile,
} from './lpih-bridge'
export { dependencyMatches, noteDoubts, treeMatches } from './project-files'
export { isPyreonPackageFile } from './pyreon-package-file'
export { compileSolid } from './solid-reads'
export { ModuleSyntax } from './module-syntax'
export { isTestRunner } from './server-condition'
export { type KnownUsers, USERS_FLAG } from './users-flag'

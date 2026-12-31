/**
 * `@pyreon/atlas/discover` — real component discovery (dev/build-time, Node
 * only). Scans a project's source for exported components + their prop types,
 * so the catalog is the project's ACTUAL components rather than a hand-written
 * registry. Kept in its own subpath so `typescript` + `node:fs` never reach the
 * client-safe `@pyreon/atlas/auto` entry.
 */
export { scanSource } from './scan'
export type { PackageMap } from './workspace-packages'
export {
  buildPackageMap,
  entryFromExports,
  packageEntry,
  resolveWorkspaceSpecifier,
} from './workspace-packages'
export type { UnmatchedFile } from './unmatched'
export { findUnmatched, formatUnmatched, pascalExports } from './unmatched'
export type { DiscoverOptions } from './discover'
export {
  DEFAULT_EXTENSIONS,
  DEFAULT_IGNORE,
  discoverComponents,
  fileDiscoveryPlugin,
  listComponentFiles,
} from './discover'
export { workspacePackageDirs } from './workspace'
export type { RocketstyleDiscoveryOptions } from './rocketstyle'
export { discoverRocketstyle, readDimensions } from './rocketstyle'
export type { AtlasConfig, LoadedConfig, PageMeta, ProjectRoot } from './config'
export { loadAtlasConfig, validatePages, validateProjects } from './config'
export type { LoadResult, ModuleLoader } from './load'
export type { MountRuntime } from '../verify/harness'
export {
  componentLoaderPlugin,
  createModuleLoader,
  dualInstanceDetail,
  loadComponent,
  isDualInstanceFailure,
  loadRuntime,
  runtimeLoader,
} from './load'
export {
  classifyLoadErrors,
  formatBrokenImports,
  formatPluginVirtuals,
  isPluginVirtual,
  type ClassifiedLoadErrors,
  type LoadError,
  type LoadErrorKind,
  specifierFrom,
} from './load-errors'
export { otherLayersWarning } from './other-layers'
export {
  mergeAlias,
  normalizeAlias,
  projectAlias,
  type AliasEntry,
  type ProjectAliasResult,
} from './project-alias'

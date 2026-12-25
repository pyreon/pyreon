import { name as __pkgName, version as __pkgVersion } from '../package.json' with { type: 'json' }
import { registerSingleton } from '@pyreon/reactivity'

// Singleton sentinel — fail-loud detection of duplicate @pyreon/head
// instances in the same heap. See @pyreon/reactivity/singleton-sentinel for
// full rationale. Hardcoded version is acceptable here — it's a diagnostic
// aid, not a load-bearing identity check.
registerSingleton(__pkgName, __pkgVersion, import.meta.url)

export type {
  BaseTag,
  HeadContextValue,
  HeadEntry,
  HeadTag,
  LinkTag,
  MetaTag,
  NoscriptTag,
  ScriptTag,
  SpeculationEagerness,
  SpeculationRule,
  SpeculationRules,
  StyleTag,
  UseHeadInput,
  WithDataAttributes,
} from './context'
export { createHeadContext, HeadContext } from './context'
export type { HeadProviderProps } from './provider'
export { HeadProvider, provideHead } from './provider'
export { useHead } from './use-head'

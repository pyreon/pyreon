import type { ResolvedConfig } from 'vite'
import type { I18nRoutingConfig } from './i18n-routing'

/**
 * What the prerender pass tells the sitemap plugin. In memory and not in a
 * file of the output, because a static host serves every file there.
 */
export interface PrerenderedList {
  /** Every page that was written. */
  paths: string[]
  /** Paths the app answered with `notFound()`, that a guard did not let through, or that have no route. */
  unlisted: string[]
  i18n?: I18nRoutingConfig | undefined
}

// By Vite's resolved config: the plugins of one build get the same object, two
// builds never share one, and the list is garbage collected with it.
const lists = new WeakMap<ResolvedConfig, PrerenderedList>()

/** `undefined` forgets the list of the build before, in watch mode. */
export function setPrerenderedList(build: ResolvedConfig, list: PrerenderedList | undefined): void {
  if (list) lists.set(build, list)
  else lists.delete(build)
}

export const getPrerenderedList = (build: ResolvedConfig): PrerenderedList | undefined => lists.get(build)

import { getActiveRouter } from '@pyreon/router'
import { actionBase } from './action-wire'
import { joinBase } from './join-base'

export interface OgImagePathOptions {
  /** The locale the image is for. Without one: the image of a plugin without `locales`. */
  locale?: string | undefined
  /** The `outDir` of the plugin. Default: "og" */
  outDir?: string | undefined
  /** The `format` of the template. Default: "png" */
  format?: 'png' | 'jpeg' | undefined
}

/**
 * The path of the OG image for a template and locale, under the app's base. The base comes from the running app, so call it
 * in a component.
 *
 * @example
 * ```ts
 * ogImagePath('default') // → "/og/default.png", or "/blog/og/default.png" with `base: "/blog/"`
 * ogImagePath('default', { locale: 'de' }) // → "/og/default-de.png"
 * ogImagePath('hero', { locale: 'en', outDir: 'images' }) // → "/images/hero-en.png"
 * ```
 */
export function ogImagePath(templateName: string, options: OgImagePathOptions = {}): string {
  const { locale, outDir = 'og', format = 'png' } = options
  const ext = format === 'jpeg' ? 'jpg' : 'png'
  const suffix = locale ? `-${locale}` : ''

  return joinBase(actionBase(getActiveRouter()), `${outDir}/${templateName}${suffix}.${ext}`)
}

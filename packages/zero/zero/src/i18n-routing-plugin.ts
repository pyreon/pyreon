import type { Plugin } from 'vite'
import type { I18nRoutingConfig } from './i18n-routing'

export type { I18nRoutingConfig } from './i18n-routing'

/**
 * @deprecated Locale detection is configured by `zero({ i18n })` and runs in
 * the shared request pipeline, in `zero dev` and in the production server
 * alike (#5086). This plugin adds nothing: remove it and put its options
 * (`detectLocale`, `cookieName`, `strategy`) in `zero({ i18n })`.
 *
 * It used to install the locale redirect as a Vite dev-server middleware, so
 * production never negotiated the locale. Kept so existing `vite.config.ts`
 * files keep loading; it warns once when the dev server or a build starts.
 */
export function i18nRouting(config: I18nRoutingConfig): Plugin {
  void config
  let warned = false

  return {
    name: 'pyreon-zero-i18n-routing',
    configResolved(resolved) {
      if (warned) return
      warned = true
      resolved.logger.warn(
        '[Pyreon] i18nRouting() is deprecated and does nothing: locale detection now runs from zero({ i18n }) in ' +
          'dev and in production. Remove i18nRouting() from vite.config and pass its options (detectLocale, ' +
          'cookieName, strategy) to zero({ i18n }).',
      )
    },
  }
}

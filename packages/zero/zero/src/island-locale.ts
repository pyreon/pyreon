/**
 * The routed locale for the islands of an islands-only page.
 *
 * Such a page starts no router and loads no routes module, so nothing there
 * registers the `zero({ i18n })` config or renders `LocaleRoot`: an island
 * would format in the browser's language over HTML the server wrote in the
 * URL's. `startIslands` passes the config zero compiled into the client
 * (`__ZERO_I18N__`), and the root below provides what `LocaleRoot` provides in
 * an app page. The URL decides, matched against the configured locales, by the
 * same function the server uses. `<html lang dir>` is already in the document.
 *
 * Imports no router: `routeLocale` would bring it into every islands-only page.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { h, nativeCompat, provideLocaleSource } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import type { IslandRootLoader } from './client-marker'
import { currentPath, extractLocaleFromPath } from './i18n-locale-path'
import type { I18nRoutingConfig } from './i18n-routing'
import { _registerI18nConfig } from './i18n-routing-state'

/**
 * Register the config (so `useLocale()`, `routeLocale` and `switchLocale()`
 * work inside an island) and return the island root: the locale provider
 * around the app's own `islandRoot`, so the app's providers can read it and
 * can provide another.
 */
export function localeIslandRoot(
  config: I18nRoutingConfig,
  islandRoot: IslandRootLoader | undefined,
): () => Promise<ComponentFn> {
  _registerI18nConfig(config)

  return async () => {
    const loaded = await islandRoot?.()
    const Inner = typeof loaded === 'object' ? loaded.default : loaded
    function IslandLocaleRoot(props: Props & { children?: VNodeChild }): VNodeChild {
      provideLocaleSource({
        locale: () => extractLocaleFromPath(currentPath()).locale,
      })

      return Inner ? h(_appComponent(Inner), null, props.children) : props.children
    }

    return nativeCompat(IslandLocaleRoot)
  }
}

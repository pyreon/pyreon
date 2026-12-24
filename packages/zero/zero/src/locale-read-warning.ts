import { getContextOwner, isClient } from '@pyreon/reactivity'
import { getActiveRouter } from '@pyreon/router'
import { registeredI18nConfig } from './i18n-routing-state'

/** Places in the code already warned about, as call stacks. Development only, and capped, so it cannot grow with traffic. */
const warnedReads = new Set<string>()

/**
 * Development only: warn when the locale is read where it is not the page's.
 * In a browser that is a route loader (known until its first `await`): the
 * previous page is still on screen. A component that reads it because the
 * loader wrote a signal reads its own page's locale. On a server it is any code outside the
 * app's components, where no router is active. Once per place in the code, so a
 * second wrong loader is reported too and a repeated request is not.
 */
export function warnLocaleReadOutsidePage(): void {
  if (registeredI18nConfig() === undefined) return
  const wrong = isClient
    ? (globalThis as { __PYREON_LOADER_RUNNING__?: boolean }).__PYREON_LOADER_RUNNING__ === true && getContextOwner() === null
    : !getActiveRouter()
  if (!wrong) return
  const stack = new Error('read here').stack ?? ''
  // The calls down to the last `await`. What stands below them differs from request to request: Node adds frames of its own when
  // another timer ended together with the one the loader waited for, and they push others out, because a stack holds ten.
  const place = stack.split(/\n *at (?:async |[^\n]*\bnode:)/, 1)[0] ?? stack
  if (warnedReads.has(place) || warnedReads.size >= 50) return
  warnedReads.add(place)
  console.warn(
    `[Pyreon] The locale was read outside the page it is for (in a route loader${isClient ? '' : ', a middleware or a server island'}), so it is not that page's locale. In a loader use extractLocaleFromPath(ctx.path).locale, and pass it on: formatNumber(value, { locale }).${isClient ? '' : ' Pass a server island its locale as a prop.'}\n${stack}`,
  )
}

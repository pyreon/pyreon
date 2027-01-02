import { provide, useContext } from '@pyreon/core'
import { _HeadContext, _HiddenPart, _RouteTitles, type _TitleEntry, type _TitleHead } from '@pyreon/core/internal'
import { effect, getCurrentScope, isClient, onScopeDispose, untrack } from '@pyreon/reactivity'
import type { RouteRecord, RouterInstance, ViewTitle, ViewTitles } from './types'

const hasTitle = ({ meta, notFoundMeta, children }: RouteRecord): boolean => !!(meta?.title || notFoundMeta?.title || children?.some(hasTitle))

/**
 * `null`: no route has a title, and no view does anything for one. Asked once: a router reads its table of routes once. A router
 * that a test writes by hand can come without one.
 */
function titlesOf(router: RouterInstance): ViewTitles | null {
  if (router._titles !== undefined) return router._titles
  const titles: ViewTitles = {
    views: new Set(),
    isWritten() {
      // The innermost head that has a title: one that a view stands in can be there for something else.
      let head: _TitleHead | undefined
      for (const { own } of titles.views) {
        const its = own ?? titles.head
        if (its !== head && its?.titleNow?.().title) head = its
      }

      return !!head?.sync && !head.waits
    },
  }

  return (router._titles = router.routes?.some(hasTitle) ? titles : null)
}

/** Called by the provider of a router. A memory router is a part of the page, and the title belongs to the page. */
export function offerTitles(router: RouterInstance): void {
  if (!isClient || router.mode === 'memory') return
  const titles = titlesOf(router)
  if (!titles) return
  provide(_RouteTitles, (head) => {
    titles.head = head
    for (const view of titles.views) if (!view.own) view.start(head)
  })
}

/**
 * The view of a route says its title (`meta.title`) to the head of the page, as if it were the first `useHead()` of the
 * component of the route: the one of a layout around it counts less, the page's own counts more, and `titleTemplate` applies.
 * Without a head there is nobody to say it to, and the view does nothing until one comes.
 *
 * `say` of what it returns is for the view to call before it shows another page: what that page says is new then, so its title
 * counts more than one that stands beside the view.
 */
export function sayTitle(router: RouterInstance, record: () => RouteRecord | null): ViewTitle | undefined {
  if (router.mode === 'memory') return
  const id = Symbol()
  const own = useContext(_HeadContext)
  const isOut = useContext(_HiddenPart) ?? undefined
  const entryOf = (route: RouteRecord | null): _TitleEntry => ({
    tags: route?.meta?.title ? [{ tag: 'title', key: 'title', children: route.meta.title, ...(process.env.NODE_ENV !== 'production' && { route: route.path }) }] : [],
    isOut,
  })
  if (!isClient) {
    own?.add(id, entryOf(record()))

    return
  }
  const titles = titlesOf(router)
  if (!titles) return
  const scope = getCurrentScope()!
  const headNow = (): _TitleHead | undefined => own ?? titles.head
  const view: ViewTitle = {
    own,
    start(head) {
      let entry = entryOf(untrack(record))
      head.add(id, entry)
      view.say = (route) => {
        entry = entryOf(route)
        // Without it nobody writes yet.
        if (head.retitle) head.retitle(id, entry)
        else head.add(id, entry)
      }
      if (!isOut) return
      // In the scope of the view: what calls this can be a component that leaves before it.
      scope.runInScope(() =>
        effect(() => {
          // Another tab is selected: what the head has worked out is old.
          isOut()
          head.add(id, entry)
          head.sync?.()
        }),
      )
    },
  }
  titles.views.add(view)
  onScopeDispose(() => {
    titles.views.delete(view)
    headNow()?.remove(id)
    headNow()?.sync?.()
  })
  const head = headNow()
  if (head) view.start(head)

  return view
}

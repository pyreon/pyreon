/** Every way in which the title of a page can be said: by its route (`meta.title`), and with `useHead()`, of a layout and of the page. */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { lazy, type RouteRecord, RouterView } from '@pyreon/router'

const SAYS = ['the route of the layout', 'the layout', 'the route of the page', 'the page'] as const

/** Who says a title, and whether the layout has a `titleTemplate`. */
export interface Case {
  says: Record<(typeof SAYS)[number], boolean>
  hasTemplate: boolean
}

export const CASES: readonly Case[] = Array.from({ length: 2 ** (SAYS.length + 1) }, (_, bits) => ({
  says: Object.fromEntries(SAYS.map((who, nth) => [who, !!(bits & (1 << nth))])) as Case['says'],
  hasTemplate: !!(bits & (1 << SAYS.length)),
}))

export const nameOf = ({ says, hasTemplate }: Case): string => `${SAYS.filter((who) => says[who]).join(' + ') || 'nobody'}${hasTemplate ? ', titleTemplate' : ''}`

/** The innermost one counts, whoever comes later in the tree. */
export function titleOf({ says, hasTemplate }: Case): string | undefined {
  const who = SAYS.findLast((one) => says[one])

  return who && (hasTemplate ? `${who} | Site` : who)
}

const text = (name: string): ComponentFn => () => h('p', null, name)

/** `/page` as the case says, beside `/start` with a title of its own, both in one layout. */
export function routesOf({ says, hasTemplate }: Case, how: 'at once' | 'lazy' = 'at once'): RouteRecord[] {
  const Layout: ComponentFn = () => {
    if (says['the layout'] || hasTemplate) useHead({ ...(says['the layout'] && { title: 'the layout' }), ...(hasTemplate && { titleTemplate: '%s | Site' }) })

    return h('main', null, h(RouterView, null))
  }
  const Page: ComponentFn = () => {
    if (says['the page']) useHead({ title: 'the page' })

    return h('p', null, 'PAGE')
  }
  const Start: ComponentFn = () => {
    useHead({ title: 'the page' })

    return h('p', null, 'START')
  }

  return [
    {
      path: '/',
      component: Layout,
      ...(says['the route of the layout'] && { meta: { title: 'the route of the layout' } }),
      children: [
        { path: '/start', component: Start, meta: { title: 'the start' } },
        { path: '/none', component: text('NONE') },
        {
          path: '/page',
          component: how === 'lazy' ? lazy(async () => ({ default: Page })) : Page,
          ...(says['the route of the page'] && { meta: { title: 'the route of the page' } }),
        },
      ],
    },
    { path: '*', component: text('nothing here') },
  ]
}

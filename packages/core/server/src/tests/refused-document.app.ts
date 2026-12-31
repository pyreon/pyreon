/** The app of the documents in `refused-document.pages.ts`. It runs in a frame, and writes what it does into `top.ran`. */
import { h } from '@pyreon/core'
import { effect, resetScope } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import { islandsOnlyPages, startClient } from '../client'

const say = (what: string): void => void (window.parent as unknown as { ran: string[] }).ran.push(what)

const Page = () => {
  say('component')
  effect(() => say('effect'))

  return h('section', { id: 'page' }, 'built in the browser')
}

const loader = async () => say('loader')

const later = (ms: number) => new Promise((r) => setTimeout(r, ms))

Object.assign(window, { reset: () => resetScope('user', { tabs: false }) })

new MutationObserver(() => {
  const alert = document.querySelector('[role=alert]')
  if (alert) say(`shows ${alert.textContent}`)
}).observe(document, { childList: true, subtree: true })

startClient({
  App: () => h('main', null, h(RouterView, null)),
  container: '#app',
  islandsOnly: islandsOnlyPages(() => () => {}),
  routes: [
    { path: '/refused/page', component: Page, loader, beforeEnter: () => (say('guard'), false) },
    { path: '/refused/slowly', component: Page, loader, beforeEnter: async () => (say('guard'), await later(100), false) },
    { path: '/refused/leaves', component: Page, loader, beforeEnter: () => `${window.location.origin}/refused/other?by=address` },
    { path: '/refused/leaves-page', component: Page, loader, beforeEnter: () => '/refused/other?by=page' },
    { path: '/refused/leaves-empty', component: Page, loader, beforeEnter: () => '/refused/other?by=page' },
    { path: '/refused/other', component: Page, loader, meta: { hydrate: 'islands' } as object },
    { path: '*', component: () => 'no such page' },
  ],
})

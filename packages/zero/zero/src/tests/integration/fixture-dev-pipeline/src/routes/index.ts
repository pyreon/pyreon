import { h } from '@pyreon/core'
import { defineAction } from '@pyreon/zero/actions'
import { getSession } from '@pyreon/zero/session'
import { shared } from '../actions'

// Declared on the public home page: gated by the home page's (empty) chain.
export const echo = defineAction(async (ctx) => ({ echoed: (ctx.json as { msg: string }).msg }))

// A sign-in action: its session write must reach a client caller (#5176).
export const signIn = defineAction(async (ctx) => {
  await getSession(ctx.request).set('userId', 'u2')

  return { signedIn: true }
})

export default function Home() {
  return h('h1', { 'data-action': echo.actionId, 'data-shared': shared.actionId, 'data-sign-in': signIn.actionId }, 'home')
}

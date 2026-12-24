/**
 * A sign-out in a build that was told that the app has no users
 * (`globalThis.__PYREON_USERS__`, @pyreon/vite-plugin), in Chromium: nothing is
 * registered for `resetScope()`, so it loads the document again. happy-dom loads
 * no document; what is called then is in `reset-no-users.test.ts` of
 * @pyreon/reactivity.
 */
import { afterEach, expect, it, vi } from 'vitest'
import type { AccountPage } from './fixtures/account-page'

type PageWindow = Window & { page?: AccountPage; sameDocument?: true }

const frames: HTMLIFrameElement[] = []

afterEach(() => {
  for (const frame of frames.splice(0)) frame.remove()
  localStorage.clear()
  sessionStorage.clear()
})

/** The page, in a build where the flag is `users`. `vitest.browser.config.ts` serves it. */
async function open(users: string): Promise<{ now: () => PageWindow; ready: () => Promise<AccountPage> }> {
  const frame = document.createElement('iframe')
  frame.src = `/account-page?users=${users}`
  document.body.append(frame)
  frames.push(frame)
  const now = (): PageWindow => frame.contentWindow as PageWindow

  return { now, ready: () => vi.waitFor(() => now().page ?? Promise.reject(new Error('the page has not started')), 10_000) }
}

const everywhere = (page: PageWindow): string => `${page.document.body.innerText} ${page.page?.name()} ${JSON.stringify([{ ...localStorage }, { ...sessionStorage }])}`

it.each([
  ['false', 'loads the document'],
  ['undefined', 'goes on in the same one'],
])('after a sign-out nothing of the user is left, with %s it %s', async (users) => {
  const { now, ready } = await open(users)
  const page = await ready()
  now().sameDocument = true
  // Not where the document goes on: a timer that does is the app's own to end.
  page.signIn('ada', users === 'false')
  await vi.waitFor(() => expect(everywhere(now())).toMatch(/ada wrote (?:late, )?by ada.* ada .*"draft".*"step"/s))

  const answer = await page.signOut().then(() => 'cleared', (err: AggregateError) => (err.errors[0] as Error).message)
  if (users === 'false') {
    expect(answer).toMatch(/^\[Pyreon\] resetScope\(\) was not found in the app when it was built/)
    await vi.waitFor(() => expect(now().sameDocument).toBeUndefined())
  } else expect(answer).toBe('cleared')
  const next = await ready()
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(now().sameDocument).toBe(users === 'false' ? undefined : true)
  expect(everywhere(now())).not.toContain('ada')
  expect(next.name()).toBe('nobody')

  next.signIn('bob')
  await vi.waitFor(() => expect(localStorage.getItem('draft')).toContain('bob'))
})

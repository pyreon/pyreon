/** "Who is signed in" of the router's docs, on the server: the first page. */
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import { answerAsApi, routes } from './signed-in.fixture'

afterEach(() => void vi.unstubAllGlobals())

describe.each(['string', 'stream'] as const)('a loader that asks who is signed in, on the first page (%s)', (mode) => {
  const load = (cookie?: string): Promise<Response> => {
    const handler = createHandler({ App: () => h(RouterView, null), routes, mode })

    return handler(new Request('http://localhost/members/orders', cookie ? { headers: { cookie } } : {}))
  }

  test('shows the page to a visitor with a session', async () => {
    const asked = answerAsApi(() => '')
    const answer = await load('sid=ada')
    expect(answer.status).toBe(200)
    const html = await answer.text()
    expect(html).toContain('Ada')
    expect(html).toContain('Orders')
    expect(asked).toEqual(['http://localhost:4000/api/me'])
  })

  test('sends a visitor without a session to /login', async () => {
    answerAsApi(() => '')
    const answer = await load()
    expect(answer.status).toBe(307)
    expect(answer.headers.get('Location')).toBe('/login')
    expect(await answer.text()).not.toContain('Orders')
  })
})

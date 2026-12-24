// @vitest-environment node
//
// What a server carries is one object, and `wrapServer` hands on everything.
import { h } from '@pyreon/core'
import { RouterView } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createHandler } from '../handler'
import { _serverParts, _withServerParts, wrapServer } from '../server-parts'

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- only the page below is requested
const routes = [{ path: '/q', component: () => h('p', null, 'page') }]
const handler = () => createHandler({ App: () => h(RouterView, null), routes })

describe('wrapServer', () => {
  it('answers with the function, and carries the same parts as the server', async () => {
    const server = handler()
    const wrapped = wrapServer(server, async (req) => {
      const res = await server(req)

      return new Response(`${await res.text()}<!-- traced -->`, res)
    })

    expect(await (await wrapped(new Request('http://x/q'))).text()).toMatch(/<p>page<\/p>[^]*<!-- traced -->$/)
    expect(_serverParts(server)?.front).toBeDefined()
    expect(_serverParts(wrapped)).toBe(_serverParts(server))
  })

  it('hands on parts and methods this package does not know, and leaves the function itself alone', () => {
    const parts = { front: undefined, later: 'a field of a package above' }
    const server = Object.assign(_withServerParts(async () => new Response(), parts as never), { purge: () => 'purged' })
    const answer = async (): Promise<Response> => new Response()
    const wrapped = wrapServer(wrapServer(server, answer), answer)

    expect(_serverParts(wrapped)).toBe(parts)
    expect(wrapped.purge()).toBe('purged')
    expect(Reflect.ownKeys(answer).sort()).toEqual(Reflect.ownKeys(async () => new Response()).sort())
  })

  it('refuses a first argument that is not a server, so swapped arguments are seen at start', () => {
    const server = handler()
    const answer = (req: Request) => server(req)

    expect(() => wrapServer(answer, server)).toThrow('[Pyreon] wrapServer(server, answer): the first argument is not a server.')
    expect(_serverParts(undefined)).toBeUndefined()
    expect(_serverParts({ fetch: answer })).toBeUndefined()
  })
})

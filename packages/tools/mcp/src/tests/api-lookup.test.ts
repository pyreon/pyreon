import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { apiKeyNames, buildApiLookup } from '../api-lookup'
import { API_REFERENCE } from '../api-reference'
import { createServer } from '../index'

// `get_api` matched exact keys only, so the 37 entries filed under a combined
// key (`router/notFound / NotFoundBoundary`) were unreachable by any single
// name in them — including `notFound`, which the scaffolded guidance tells
// assistants to look up.

describe('get_api lookup', () => {
  const lookup = buildApiLookup(API_REFERENCE)

  // A name two entries both document (`onDone` is in `Machine.onExit / … /
  // onDone` and in `Final states (… / onDone)`) resolves to one of them; the
  // contract is that the entry returned documents the name asked for.
  it('every name of every reference key resolves to an entry that documents it', () => {
    const unresolved: string[] = []
    for (const key of Object.keys(API_REFERENCE)) {
      const pkg = key.slice(0, key.indexOf('/'))
      for (const name of apiKeyNames(key)) {
        const hit = lookup.find(pkg, name)
        if (hit === undefined || !apiKeyNames(hit.key).includes(name)) {
          unresolved.push(`${pkg} ${name} (from ${key})`)
        }
      }
    }
    expect(unresolved).toEqual([])
  })

  it('splits combined keys, lends a Type. prefix, and reads parenthesised lists', () => {
    expect(apiKeyNames('router/notFound / NotFoundBoundary')).toEqual(
      expect.arrayContaining(['notFound', 'NotFoundBoundary']),
    )
    expect(apiKeyNames('machine/Machine.onExit / onEnter')).toContain('Machine.onEnter')
    expect(apiKeyNames('machine/Final states (final / isFinal / onDone)')).toEqual(
      expect.arrayContaining(['final', 'isFinal', 'onDone']),
    )
  })

  it('accepts the @pyreon/ scope in any case, padding, a subpath, and any symbol case', () => {
    expect(lookup.find('@pyreon/router', 'notfound')?.key).toBe('router/notFound / NotFoundBoundary')
    expect(lookup.find(' @PYREON/router ', 'notFound')?.key).toBe('router/notFound / NotFoundBoundary')
    // The guidance says to import `island` from `@pyreon/server/client`.
    expect(lookup.find('@pyreon/server/client', 'island')?.key).toBe('server/island')
  })

  // #5101 / #5049: names the scaffolded guidance teaches must resolve.
  it('finds the Plain Mode markers through core/plain, and the colour mode exports', () => {
    for (const symbol of ['state', 'state.raw', 'state.from', 'derived', 'derived.from', 'signalOf']) {
      expect(lookup.find('@pyreon/core/plain', symbol)?.key, symbol).toMatch(/^core\//)
    }
    for (const symbol of ['colorModeScript', 'colorModeScriptCspHash', 'setSSRColorModeDefault']) {
      expect(lookup.find('zero', symbol)?.key, symbol).toMatch(/^zero\/colorMode /)
    }
    expect(lookup.find('store', 'setStoreRegistryProvider')?.entry.example).not.toContain('?? new Map()')
  })

  it('does not index the last word of a descriptive key as a symbol', () => {
    expect(apiKeyNames('query/Persistence subpath re-exports')).not.toContain('re-exports')
  })

  it('suggests near matches from the same package first', () => {
    expect(lookup.suggest('router', 'NotFound')[0]).toMatch(/^router\//)
  })

  it('the get_api tool answers for a name inside a combined key', async () => {
    const [ct, st] = InMemoryTransport.createLinkedPair()
    const server = createServer()
    await server.connect(st)
    const client = new Client({ name: 'lookup', version: '0.0.0' })
    await client.connect(ct)
    try {
      for (const symbol of ['notFound', 'NotFoundBoundary']) {
        const r = (await client.callTool({ name: 'get_api', arguments: { package: 'router', symbol } })) as {
          content: Array<{ text: string }>
        }
        expect(r.content[0]?.text).toContain('## @pyreon/router — notFound / NotFoundBoundary')
      }
      // The header names the entry's package even when the scope is passed.
      const scoped = (await client.callTool({
        name: 'get_api',
        arguments: { package: '@pyreon/router', symbol: 'notFound' },
      })) as { content: Array<{ text: string }> }
      expect(scoped.content[0]?.text).toContain('## @pyreon/router — ')
      expect(scoped.content[0]?.text).not.toContain('@pyreon/@pyreon')
    } finally {
      await client.close()
      await server.close()
    }
  })
})

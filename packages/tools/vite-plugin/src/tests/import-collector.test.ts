import { describe, expect, it } from 'vitest'
import { buildLpihClientScript, resolveLpihCachePath } from '../lpih-bridge'
import {
  _getCompatTarget,
  _handleSsrRequest,
  _isPyreonWorkspaceFile,
  _isTruthyEnv,
} from '../internal'

describe('_isPyreonWorkspaceFile (L347-384)', () => {
  it('returns false for empty path / virtual modules (L351)', () => {
    const cache = new Map<string, boolean>()
    expect(_isPyreonWorkspaceFile('', cache)).toBe(false)
    expect(_isPyreonWorkspaceFile('\0virtual', cache)).toBe(false)
  })

  it('returns false for paths outside packages/', () => {
    const cache = new Map<string, boolean>()
    expect(_isPyreonWorkspaceFile('/Users/x/proj/src/foo.ts', cache)).toBe(false)
  })

  it('returns false for paths under examples/ (excluded from workspace detection)', () => {
    const cache = new Map<string, boolean>()
    expect(_isPyreonWorkspaceFile('/abs/packages/examples/demo/src/x.ts', cache)).toBe(false)
  })

  it('uses cached lookup on second call (L363-364)', () => {
    const cache = new Map<string, boolean>()
    // Plant a positive cache entry directly
    cache.set('/abs/packages/core/foo/src', true)
    expect(_isPyreonWorkspaceFile('/abs/packages/core/foo/src/index.ts', cache)).toBe(true)
    // And negative
    const cache2 = new Map<string, boolean>([
      ['/abs/packages/core/bar/src', false],
    ])
    expect(_isPyreonWorkspaceFile('/abs/packages/core/bar/src/index.ts', cache2)).toBe(false)
  })

  it('strips query string from id (L349-350)', () => {
    const cache = new Map<string, boolean>([['/abs/packages/foo/src', false]])
    expect(_isPyreonWorkspaceFile('/abs/packages/foo/src/x.ts?vue&type=script', cache)).toBe(false)
  })
})

describe('_handleSsrRequest (L1089-1124)', () => {
  function makeReq(url = '/', headers: Record<string, string | string[]> = {}) {
    return {
      url,
      method: 'GET' as const,
      headers: { host: 'localhost:3000', ...headers },
    } as unknown as import('node:http').IncomingMessage
  }
  function makeRes() {
    const sent: { status: number | null; headers: Record<string, string>; body: string } = {
      status: null,
      headers: {},
      body: '',
    }
    const res = {
      statusCode: 200,
      setHeader(k: string, v: string) {
        sent.headers[k] = v
      },
      end(s: string | Uint8Array) {
        sent.body = typeof s === 'string' ? s : new TextDecoder().decode(s)
        sent.status = (res as { statusCode: number }).statusCode
      },
    }
    return { res: res as unknown as import('node:http').ServerResponse, sent }
  }

  it('calls next() when entry has no callable handler/default (L1100-1102)', async () => {
    const warnings: string[] = []
    const server = {
      config: { logger: { warnOnce: (message: string) => warnings.push(message) } },
      async ssrLoadModule() {
        return { somethingElse: 'not-a-function' }
      },
    } as unknown as import('vite').ViteDevServer
    let nextCalled = false
    await _handleSsrRequest(server, '/entry.ts', '/', makeReq(), makeRes().res, () => {
      nextCalled = true
    })
    expect(nextCalled).toBe(true)
    expect(warnings).toEqual([expect.stringContaining('`/entry.ts` exports no `handler` function')])
  })

  it('invokes handler + writes html with status + headers (L1105-1124)', async () => {
    const server = {
      config: { base: '/' },
      async ssrLoadModule() {
        return {
          handler: () =>
            new Response('<html>ok</html>', {
              status: 200,
              headers: { 'content-type': 'text/html', 'x-custom': 'pyreon' },
            }),
        }
      },
      async transformIndexHtml(_: string, html: string) {
        return html.replace('ok', 'transformed')
      },
    } as unknown as import('vite').ViteDevServer
    const { res, sent } = makeRes()
    await _handleSsrRequest(server, '/entry.ts', '/page', makeReq('/page'), res, () => {})
    expect(sent.body).toContain('transformed')
    expect(sent.headers['x-custom']).toBe('pyreon')
    expect(sent.status).toBe(200)
  })

  it('falls back to `default` when `handler` is undefined', async () => {
    const server = {
      async ssrLoadModule() {
        return { default: () => new Response('<html>defaulted</html>', { status: 201 }) }
      },
      async transformIndexHtml(_: string, html: string) {
        return html
      },
    } as unknown as import('vite').ViteDevServer
    const { res, sent } = makeRes()
    await _handleSsrRequest(server, '/x.ts', '/', makeReq(), res, () => {})
    expect(sent.body).toContain('defaulted')
    expect(sent.status).toBe(201)
  })

  it('handles array-valued headers (joins via ", ")', async () => {
    const server = {
      async ssrLoadModule() {
        return {
          handler: (req: Request) =>
            new Response(`got-${req.headers.get('x-multi')}`, { status: 200 }),
        }
      },
      async transformIndexHtml(_: string, html: string) {
        return html
      },
    } as unknown as import('vite').ViteDevServer
    const { res, sent } = makeRes()
    await _handleSsrRequest(
      server,
      '/x.ts',
      '/',
      makeReq('/', { 'x-multi': ['a', 'b'] }),
      res,
      () => {},
    )
    expect(sent.body).toContain('a, b')
  })
})

describe('_isTruthyEnv (L488-492)', () => {
  it('returns false for undefined', () => {
    expect(_isTruthyEnv(undefined)).toBe(false)
  })
  it('returns true for "1" / "true" / "yes" / "on" (case-insensitive)', () => {
    for (const v of ['1', 'true', 'TRUE', 'True', 'yes', 'YES', 'on', 'ON']) {
      expect(_isTruthyEnv(v)).toBe(true)
    }
  })
  it('returns false for other strings', () => {
    for (const v of ['0', 'false', 'no', 'off', '', ' ', 'foo']) {
      expect(_isTruthyEnv(v)).toBe(false)
    }
  })
})

describe('buildLpihClientScript / resolveLpihCachePath', () => {
  it('buildLpihClientScript returns a <script type="module"> with the configured interval', () => {
    const s = buildLpihClientScript(2500)
    expect(s).toContain('<script type="module"')
    expect(s).toContain('2500')
  })

  it('resolveLpihCachePath joins projectRoot with the canonical .pyreon-lpih.json filename', () => {
    const p = resolveLpihCachePath('/abs/proj')
    expect(p).toContain('.pyreon-lpih.json')
    expect(p).toContain('/abs/proj')
  })
})

describe('_getCompatTarget (L390-404)', () => {
  it('returns undefined when compat is undefined', () => {
    expect(_getCompatTarget(undefined, '@pyreon/core')).toBeUndefined()
  })

  it('returns undefined for non-aliased non-jsx-runtime imports', () => {
    expect(_getCompatTarget('react', 'some-random-module')).toBeUndefined()
  })

  it('redirects @pyreon/core/jsx-runtime to compat per framework (L396-401)', () => {
    expect(_getCompatTarget('react', '@pyreon/core/jsx-runtime')).toBe('@pyreon/react-compat/jsx-runtime')
    expect(_getCompatTarget('preact', '@pyreon/core/jsx-runtime')).toBe('@pyreon/preact-compat/jsx-runtime')
    expect(_getCompatTarget('vue', '@pyreon/core/jsx-runtime')).toBe('@pyreon/vue-compat/jsx-runtime')
    expect(_getCompatTarget('solid', '@pyreon/core/jsx-runtime')).toBe('@pyreon/solid-compat/jsx-runtime')
    expect(_getCompatTarget('svelte', '@pyreon/core/jsx-runtime')).toBe('@pyreon/svelte-compat/jsx-runtime')
  })

  it('redirects jsx-dev-runtime too', () => {
    expect(_getCompatTarget('react', '@pyreon/core/jsx-dev-runtime')).toBe('@pyreon/react-compat/jsx-runtime')
  })
})

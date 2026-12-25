/** The rule itself: what is open, what a finding says, and how the setting is read. */
import { describe, expect, it } from 'vitest'
import {
  answerTo,
  closedMessage,
  environmentProxies,
  formatSuppressedRequests,
  loadRequestFix,
  noteRequest,
  requestIsOpen,
  requestRule,
  type SeenRequest,
  suppressedRequestsOf,
  validateAllowRequests,
  withSuppressedRequests,
} from '../requests'

const OWN = 'http://localhost:5219'
const API = 'https://api.example.com'

describe('which requests are open', () => {
  const rule = requestRule(undefined, OWN)

  it.each([
    ['GET', `${OWN}/items`, true],
    ['HEAD', `${OWN}/items`, true],
    ['POST', `${OWN}/api/pay`, false],
    ['DELETE', `${OWN}/api/items/1`, false],
    ['WebSocket', OWN.replace('http', 'ws'), false],
    ['GET', `${API}/items`, false],
    ['POST', `${API}/pay`, false],
    // Same host, another port: a backend beside the workbench.
    ['GET', 'http://localhost:3000/items', false],
    ['GET', 'data:text/plain,hi', true],
    ['GET', `blob:${OWN}/0f0f`, true],
    ['GET', 'file:///logo.png', true],
  ])('%s %s: %s', (method, url, open) => {
    expect(requestIsOpen(rule, method, url)).toBe(open)
  })

  it('a scan has no origin of its own', () => {
    expect(requestIsOpen(requestRule(undefined), 'GET', 'http://localhost/items')).toBe(false)
    expect(requestIsOpen(requestRule(['self']), 'GET', 'http://localhost/items')).toBe(false)
  })

  it('an allowed origin is open for every method and for sockets, and only that origin', () => {
    const allowed = requestRule([`${API}/`, 'wss://live.example.com'], OWN)
    expect(requestIsOpen(allowed, 'POST', `${API}/pay`)).toBe(true)
    expect(requestIsOpen(allowed, 'WebSocket', 'wss://api.example.com/live')).toBe(true)
    expect(requestIsOpen(allowed, 'WebSocket', 'wss://live.example.com/')).toBe(true)
    expect(requestIsOpen(allowed, 'GET', 'https://api.example.com.evil.test/')).toBe(false)
    expect(requestIsOpen(allowed, 'GET', 'http://api.example.com/')).toBe(false)
    expect(requestIsOpen(allowed, 'POST', `${OWN}/api/pay`)).toBe(false)
  })

  it('`self` opens the workbench’s own origin, `true` everything, `false` nothing', () => {
    expect(requestIsOpen(requestRule(['self'], OWN), 'POST', `${OWN}/api/pay`)).toBe(true)
    expect(requestIsOpen(requestRule(true, OWN), 'POST', `${API}/pay`)).toBe(true)
    expect(requestIsOpen(requestRule(false, OWN), 'POST', `${API}/pay`)).toBe(false)
  })
})

describe('the answer to a request', () => {
  it('is the rule’s, unless a check chooses another one', () => {
    const asked: string[] = []
    const rule = {
      ...requestRule([API], OWN),
      choose: ({ method, url }: { method: string; url: string }) => {
        asked.push(`${method} ${url}`)
        return url.endsWith('/slow') ? ('held' as const) : undefined
      },
    }
    expect(answerTo(rule, 'GET', `${API}/slow`)).toBe('held')
    expect(answerTo(rule, 'GET', `${API}/items`)).toBe('open')
    expect(answerTo(rule, 'POST', `${OWN}/items`)).toBe('closed')
    expect(asked).toEqual([`GET ${API}/slow`, `GET ${API}/items`, `POST ${OWN}/items`])
  })
})

describe('what is remembered of a request', () => {
  const remember = (method: string, url: string, own?: string): SeenRequest[] => {
    const seen: SeenRequest[] = []
    noteRequest(seen, method, new URL(url), 'closed', own)
    return seen
  }

  it('is the method, origin and path: no query, fragment or user info', () => {
    expect(remember('POST', 'https://user:pass@api.example.com:8443/pay?token=secret#x')).toEqual([
      { method: 'POST', address: 'https://api.example.com:8443/pay', answer: 'closed' },
    ])
  })

  it('leaves out the workbench’s own origin, whose port changes', () => {
    expect(remember('POST', `${OWN}/api/pay`, OWN)[0]?.address).toBe('/api/pay')
    expect(remember('WebSocket', 'ws://localhost:5219/live', OWN)[0]?.address).toBe('/live')
  })

  it('is nothing for an address that is its own content', () => {
    expect(remember('GET', 'data:text/plain,secret')).toEqual([])
  })

  it('keeps each request once, and a bounded number of them', () => {
    const seen: SeenRequest[] = []
    for (let i = 0; i < 300; i++) {
      noteRequest(seen, 'GET', new URL(`${API}/same`), 'closed')
      noteRequest(seen, 'GET', new URL(`${API}/${i}`), 'closed')
    }
    expect(seen).toHaveLength(100)
    expect(seen.filter(({ address }) => address.endsWith('/same'))).toHaveLength(1)
  })
})

describe('the finding', () => {
  const seen: SeenRequest[] = [
    { method: 'POST', address: `${API}/pay`, answer: 'closed' },
    { method: 'GET', address: `${API}/items`, answer: 'closed' },
    { method: 'GET', address: `${API}/slow`, answer: 'held' },
    { method: 'GET', address: `${API}/down`, answer: 'failed' },
    { method: 'GET', address: '/own', answer: 'open' },
  ]

  it('names what was closed, sorted, and leaves the status alone', () => {
    const before = {
      status: 'pass' as const,
      findings: [{ code: 'nothing-to-drive' as const, message: 'other' }],
    }
    const check = withSuppressedRequests(before, seen)
    expect(check.status).toBe('pass')
    expect(check.findings?.map(({ code }) => code)).toEqual([
      'nothing-to-drive',
      'requests-suppressed',
    ])
    const { message, fix } = check.findings![1]!
    expect(message.endsWith(`: GET ${API}/items, POST ${API}/pay`)).toBe(true)
    expect(fix).toContain('allowRequests')
    expect(fix).toContain('--allow-requests')
  })

  it('is absent when nothing was closed', () => {
    const check = { status: 'pass' as const }
    expect(withSuppressedRequests(check, seen.slice(2))).toBe(check)
  })

  it('is grouped by request for the summary', () => {
    const checks = [withSuppressedRequests({ status: 'pass' }, seen), { status: 'skip' as const }]
    const scenarios = ['d', 'c', 'b', 'a'].map((id) => ({ id, checks }))
    const loading: SeenRequest[] = [
      { method: 'GET', address: `${API}/flags`, answer: 'closed' },
      // Sent by a scenario as well, so it belongs to that one.
      { method: 'POST', address: `${API}/pay`, answer: 'closed' },
    ]
    const { suppressedRequests } = suppressedRequestsOf(scenarios, loading)
    expect(suppressedRequests).toEqual([
      { request: `GET ${API}/flags`, scenarios: [] },
      { request: `GET ${API}/items`, scenarios: ['a', 'b', 'c', 'd'] },
      { request: `POST ${API}/pay`, scenarios: ['a', 'b', 'c', 'd'] },
    ])
    const text = formatSuppressedRequests(suppressedRequests!).join('\n')
    expect(text).toContain('while the project loaded')
    expect(text).toContain('in a, b, c +1 more')
    expect(suppressedRequestsOf([], [])).toEqual({})
  })

  it('and the error of a closed request say what to change', () => {
    expect(closedMessage()).toMatch(/^\[Pyreon Atlas\]/)
    expect(closedMessage()).toContain('with `allowRequests` in atlas.config.ts')
  })

  it('a request of the config itself points to the command line, where alone it can be allowed', () => {
    const { suppressedRequests } = suppressedRequestsOf([], [], [seen[1]!])
    expect(suppressedRequests).toEqual([
      { request: `GET ${API}/items`, scenarios: [], byConfig: true },
    ])
    expect(formatSuppressedRequests(suppressedRequests!).join('\n')).toContain(
      'while atlas.config.ts loaded: only `--allow-requests <origin>` opens it there',
    )
    expect(closedMessage(true)).toMatch(/^\[Pyreon Atlas\]/)
    expect(closedMessage(true)).toContain('Allow its origin with `--allow-requests <origin>`')
  })

  it('of a module that waits for a request names the origin to allow', () => {
    expect(loadRequestFix(`GET ${API}/flags`)).toContain(`allowRequests: ["${API}"]`)
    expect(loadRequestFix(`GET ${API}/flags`)).toContain(`--allow-requests ${API}`)
    // A relative address has no origin to name.
    expect(loadRequestFix('GET /flags')).toContain('allowRequests: ["https://api.example.com"]')
  })
})

describe('the proxies of the environment', () => {
  it('are read in any case, with or without a scheme, and not when they are no address', () => {
    const env = { HTTP_PROXY: 'corp:3128', https_proxy: 'https://secure:8443', ALL_PROXY: 'not a proxy', all_proxy: '' }
    expect(environmentProxies(env).map(({ href }) => href)).toEqual(['https://secure:8443/', 'http://corp:3128/'])
  })
})

describe('the setting', () => {
  it.each([
    [true],
    [false],
    [[]],
    [['self', API, `${API}/`, 'http://localhost:3000', 'wss://live.example.com']],
  ])('accepts %j', (value) => {
    expect(validateAllowRequests(value)).toBeUndefined()
  })

  it.each([
    [['https://api.example.com/v1'], 'not an origin'],
    [['*'], 'not an origin'],
    [['https://*.example.com'], 'not an origin'],
    [['api.example.com'], 'not an origin'],
    [['https://a:99999'], 'not an origin'],
    [[5], 'not an origin'],
    ['https://api.example.com', 'must be `true` or an array'],
  ])('rejects %j', (value, reason) => {
    expect(validateAllowRequests(value)).toContain(reason)
  })
})

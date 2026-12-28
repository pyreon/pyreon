// The emit half of the whole-call deadline (#4978). The runtimes own the deadline (`PyreonHttpPipeline.run` on both
// targets, tested in PyreonHttpDeadlineTests.swift and PyreonHttpTest.kt); what the emit must do is hand them ONE call
// that carries both the request's `timeoutMs` and the client's whole `use: [...]` chain, `retry` included, so the
// runtime's single deadline encloses every attempt and backoff. A `timeoutMs: false` client emits no `timeoutMs`: no
// deadline at all, as on the web.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const app = (timeout: string): string => `import { createHttp } from '@pyreon/http'
import { retry } from '@pyreon/http/middleware'
import { Stack, Button } from '@pyreon/primitives'
const api = createHttp({ baseUrl: 'https://a.dev', timeoutMs: ${timeout}, use: [retry()] })
const ping = api.endpoint('GET /ping')
export function App() {
  return <Stack><Button onPress={async () => { await ping() }}>Go</Button></Stack>
}`

describe('an endpoint call hands the runtime ONE deadline around the whole chain', () => {
  it('Swift: the timeout and the retry layer reach the same PyreonHttp.call', () => {
    const r = transform(app('1000'), { target: 'swift' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain(
      'PyreonHttp.call(PyreonHttpRequest(method: .get, url: "https://a.dev/ping", timeoutMs: 1000), middleware: [.throwHttpErrors, .retry(PyreonRetryPolicy())] as [PyreonHttpMiddleware])',
    )
  })

  it('Kotlin: the timeout and the retry layer reach the same PyreonHttp.call', () => {
    const r = transform(app('1000'), { target: 'kotlin' })
    expect(r.warnings).toEqual([])
    expect(r.code).toContain('PyreonHttpRequest(method = PyreonHttpMethod.GET, url = "https://a.dev/ping", timeoutMs = 1000L)')
    expect(r.code).toContain(
      'PyreonHttp.call(__request, fallback = PyreonHttpOkHttp, middleware = listOf<PyreonHttpMiddleware>(PyreonHttpMiddleware.ThrowHttpErrors, PyreonHttpMiddleware.Retry(PyreonRetryPolicy())))',
    )
  })

  it('timeoutMs: false emits no native timeoutMs on either target (no deadline, as on the web)', () => {
    expect(transform(app('false'), { target: 'swift' }).code).not.toContain('timeoutMs')
    expect(transform(app('false'), { target: 'kotlin' }).code).not.toContain('timeoutMs')
  })
})

import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

// #5084: the router's document-load funnel refused to load a data request's
// page answer. The messages are the REAL runtime text, captured from
// `packages/core/router/src/router.ts` (`documentNavigation`), plus the HTTP
// 401 an older router threw for a refusing gate.
describe('diagnoseError — a page answered the data request (#5084)', () => {
  it('explains the funnel refusal (URL on screen, hash mode, not same-origin)', () => {
    for (const why of [
      'it is the page already on screen, and loading it again would loop',
      'a "hash"-mode router cannot load a route as a document (use mode: \'history\' with server loaders)',
      'the path is not a plain same-origin path',
    ]) {
      const d = diagnoseError(
        `Error: [Pyreon Router] The server answered the data request for "/dash" with a page instead of loader data (a middleware redirect, a 401/403, or a proxy or SPA fallback in front of the data endpoint), and only a full page load can show it — but ${why}. Check what answers /_pyreon/data for this path.`,
      )
      expect(d?.cause).toContain('/_pyreon/data')
      expect(d?.fix).toContain("mode: 'history'")
    }
  })

  it('explains the HTTP 401 / 403 an older router threw for a refusing gate', () => {
    expect(diagnoseError('Error: [Pyreon Router] data endpoint returned HTTP 401')?.cause).toContain('401/403')
    expect(diagnoseError('[Pyreon Router] data endpoint returned HTTP 403')?.cause).toContain('401/403')
  })

  it('does not claim the loader-failure 500 or an unrelated message', () => {
    expect(diagnoseError('[Pyreon Router] data endpoint returned HTTP 500')?.cause ?? '').not.toContain('401/403')
    expect(diagnoseError('TypeError: x is not a function')?.cause ?? '').not.toContain('/_pyreon/data?path')
  })

  it.each([
    'a server loader (hasServerLoader)',
    'middleware on the server (hasServerMiddleware)',
  ])('explains a route with %s on a router without the serverData() client', (what) => {
    const d = diagnoseError(
      `[Pyreon Router] Route "/dash" has ${what}, but this router has no server-data client to fetch it. Pass createRouter({ serverData: serverData() }) (from @pyreon/router); zero's generated routes do this for you.`,
    )
    expect(d?.fixCode).toContain('serverData: serverData()')
  })
})

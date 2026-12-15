import { diagnoseError } from '../diagnose'
import { readRevalidateExport, revalidateExportProblem } from '../fs-route-convention'
import { parseSync } from 'oxc-parser'

function problemFor(source: string): string {
  const program = parseSync('route.tsx', source, { sourceType: 'module', lang: 'tsx' }).program as unknown as Parameters<typeof readRevalidateExport>[0]
  const result = readRevalidateExport(program)
  if (result === undefined || result.status === 'value') throw new Error('expected a problem')

  return revalidateExportProblem(result)
}

describe('diagnose: a route revalidate export that cannot be read statically', () => {
  it.each([
    ['a reference', 'const TTL = 60\nexport const revalidate = TTL'],
    ['export let', 'export let revalidate = 60'],
    ['a re-export', "export { revalidate } from './ttl'"],
  ])('matches the build / lint message for %s', (_label, source) => {
    const message = `[Pyreon] Route "blog.tsx": ${problemFor(source)}`
    expect(diagnoseError(message)?.cause).toContain('without running the module')
  })

  it('matches the doctor SSG audit message', () => {
    const audit =
      '`export const revalidate` must be a NUMERIC LITERAL (e.g. `60`, `3600`) or `false` — anything else (a variable reference, math, a call, a string) is a build error in @pyreon/zero, which reads the value without running the module.'
    expect(diagnoseError(audit)?.fix).toContain('export const revalidate = 3600')
  })

  it('does not match an unrelated revalidate message', () => {
    expect(diagnoseError('[Pyreon] revalidateTag requires a store with setTags/keysByTag')).toBeNull()
  })
})

// The inline `<Defer>` form warns when its child uses `await` / `yield`
// (compiler `defer-inline.ts`). The warning must be explained by diagnose.
import { describe, expect, it } from 'vitest'
import { transformDeferInline } from '../defer-inline'
import { diagnoseError } from '../diagnose'

describe('diagnose: an inline <Defer> whose child uses await', () => {
  it('explains the warning the compiler really emits', () => {
    const source = [
      "import { Defer } from '@pyreon/core'",
      "import { Chart } from './Chart'",
      'export async function Page() {',
      '  return <Defer when={open}><Chart data={await load()} /></Defer>',
      '}',
    ].join('\n')
    const { warnings } = transformDeferInline(source, 'page.tsx')
    const warning = warnings.find((w) => w.code === 'defer-inline/suspending-child')

    expect(warning).toBeDefined()

    const d = diagnoseError(warning!.message)

    expect(d?.cause).toContain('render-prop arrow')
    expect(d?.fix).toContain('`chunk` prop')
    expect(d?.fixCode).toContain('const data = await load()')
  })

  it('does not match the chunk-load failure message', () => {
    const d = diagnoseError('[Pyreon] <Defer> failed to load and no <ErrorBoundary> encloses it, so nothing is rendered.')

    expect(d?.cause).not.toContain('render-prop arrow')
  })
})

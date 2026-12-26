import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { zeroRevalidateHandler } from '../codemods/zero-revalidate-handler'

const run = (src: string, path = 'src/routes/api/_pyreon-revalidate.ts') => zeroRevalidateHandler.transform(src, path)

describe('zero-revalidate-handler', () => {
  it('renames the import, the calls and the types', () => {
    expect(
      run(
        `import { vercelRevalidateHandler, type VercelRevalidateHandlerOptions } from '@pyreon/zero/server'\nconst options: VercelRevalidateHandlerOptions = { onRevalidate }\ntype H = typeof vercelRevalidateHandler\nexport const POST = vercelRevalidateHandler(options)\n`,
      ),
    ).toBe(
      `import { revalidateHandler, type RevalidateHandlerOptions } from '@pyreon/zero/server'\nconst options: RevalidateHandlerOptions = { onRevalidate }\ntype H = typeof revalidateHandler\nexport const POST = revalidateHandler(options)\n`,
    )
  })

  it('keeps the local name when the new one is taken', () => {
    expect(run(`import { vercelRevalidateHandler } from '@pyreon/zero/server'\nconst revalidateHandler = vercelRevalidateHandler({ onRevalidate })\n`)).toBe(
      `import { revalidateHandler as vercelRevalidateHandler } from '@pyreon/zero/server'\nconst revalidateHandler = vercelRevalidateHandler({ onRevalidate })\n`,
    )
  })

  it.each([
    ['a shorthand property', 'export const api = { vercelRevalidateHandler }\n'],
    ['a local of the same name', 'function f(vercelRevalidateHandler: () => void) { vercelRevalidateHandler() }\n'],
    ['an export of the binding', 'export { vercelRevalidateHandler }\n'],
    ['a member of the same name', 'other.vercelRevalidateHandler()\n'],
  ])('keeps the local name next to %s', (_label, body) => {
    expect(run(`import { vercelRevalidateHandler } from '@pyreon/zero/server'\n${body}`)).toBe(
      `import { revalidateHandler as vercelRevalidateHandler } from '@pyreon/zero/server'\n${body}`,
    )
  })

  it('handles an alias and a re-export', () => {
    expect(run(`import { vercelRevalidateHandler as make } from '@pyreon/zero/server'\nexport const POST = make({})\n`)).toBe(
      `import { revalidateHandler as make } from '@pyreon/zero/server'\nexport const POST = make({})\n`,
    )
    expect(run(`export { vercelRevalidateHandler } from '@pyreon/zero/server'\n`)).toBe(
      `export { revalidateHandler as vercelRevalidateHandler } from '@pyreon/zero/server'\n`,
    )
  })

  it('leaves other modules, other names and migrated files alone', () => {
    expect(run(`import { vercelRevalidateHandler } from './mine'\nvercelRevalidateHandler()\n`)).toBeNull()
    expect(run(`import { createServer } from '@pyreon/zero/server'\n// vercelRevalidateHandler\n`)).toBeNull()
    const once = run(`import { vercelRevalidateHandler } from '@pyreon/zero/server'\nexport const POST = vercelRevalidateHandler({ onRevalidate })\n`) as string
    expect(run(once)).toBeNull()
    const aliased = run(`import { vercelRevalidateHandler } from '@pyreon/zero/server'\nexport { vercelRevalidateHandler }\n`) as string
    expect(run(aliased)).toBeNull()
  })

  it('runs in an upgrade that crosses 0.60', () => {
    expect(CODEMODS).toContain(zeroRevalidateHandler)
    expect(selectCodemods('0.59.1', '0.60.0')).toContain(zeroRevalidateHandler)
    expect(selectCodemods('0.60.0', '0.61.0')).not.toContain(zeroRevalidateHandler)
  })
})

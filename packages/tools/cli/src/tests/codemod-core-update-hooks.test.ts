/** `core-update-hooks`: `onUpdate` and `onErrorCaptured` left `@pyreon/core`; every use is listed, nothing is rewritten. */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { applyCodemod } from '../codemods/apply'
import { coreUpdateHooks } from '../codemods/core-update-hooks'

const listed = (source: string, path = 'src/a.tsx') =>
  applyCodemod(coreUpdateHooks, source, path).byHand.map(({ line, message }) => [line, /^`(\w+)` is gone/.exec(message)?.[1]])

describe('core-update-hooks', () => {
  it('lists each call, also under another name', () => {
    expect(
      listed(`import { onMount, onUpdate, onErrorCaptured as captured } from '@pyreon/core'
export function Page() {
  onMount(() => {})
  onUpdate(() => {})
  captured(() => true)
  onUpdate(() => {})
  return null
}
`),
    ).toEqual([
      [4, 'onUpdate'],
      [5, 'onErrorCaptured'],
      [6, 'onUpdate'],
    ])
  })

  it('lists where the file gets one that it does not call', () => {
    expect(
      listed(`import { onUpdate } from '@pyreon/core'
import * as Core from '@pyreon/core'
export { onErrorCaptured } from '@pyreon/core'
use(onUpdate)
Core.onUpdate(() => {})
const { onErrorCaptured: c } = await import('@pyreon/core')
`),
    ).toEqual([
      [1, 'onUpdate'],
      [3, 'onErrorCaptured'],
      [5, 'onUpdate'],
      [6, 'onErrorCaptured'],
    ])
  })

  it('lists what a file takes with require()', () => {
    expect(listed(`const { onUpdate } = require('@pyreon/core')\nrequire('@pyreon/core').onErrorCaptured(f)\nrequire('./own').onUpdate(f)\n`, 'a.cjs')).toEqual([
      [1, 'onUpdate'],
      [2, 'onErrorCaptured'],
    ])
  })

  it('says what takes the place', () => {
    const { byHand } = applyCodemod(coreUpdateHooks, `import { onErrorCaptured, onUpdate } from '@pyreon/core'\nonUpdate(f)\nonErrorCaptured(g)\n`, 'a.ts')
    expect(byHand.map(({ message }) => message)).toEqual([expect.stringContaining('`effect()`'), expect.stringContaining('`<ErrorBoundary fallback={…}>`')])
  })

  it("leaves Vue mode, a function of the file's own and a local one alone", () => {
    expect(listed(`import { onErrorCaptured } from '@pyreon/vue-compat'\nonErrorCaptured(f)\n`)).toEqual([])
    expect(listed(`import { h } from '@pyreon/core'\nimport { onUpdate } from './mine'\nonUpdate(h)\n`)).toEqual([])
    expect(
      listed(`import { onUpdate } from '@pyreon/core'
function own(onUpdate: () => void) {
  onUpdate()
}
onUpdate(own)
`),
    ).toEqual([[5, 'onUpdate']])
  })

  it('changes nothing', () => {
    const source = `import { onUpdate } from '@pyreon/core'\nonUpdate(f)\n`
    expect(coreUpdateHooks.transform(source, 'a.ts')).toBeNull()
  })

  it('runs once, for the version without them', () => {
    expect(CODEMODS).toContain(coreUpdateHooks)
    expect(selectCodemods('0.61.1', '0.62.0')).toEqual([coreUpdateHooks])
    expect(selectCodemods('0.61.1', '1.0.0-rc.1')).toContain(coreUpdateHooks)
    expect(selectCodemods('0.62.0', '0.63.0')).not.toContain(coreUpdateHooks)
  })
})

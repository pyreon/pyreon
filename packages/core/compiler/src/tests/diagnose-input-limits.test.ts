// The development hint for a range whose limits come after its value
// (`hintInputLimits` in runtime-dom/src/props.ts). Fed the exact text.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a range that shows a cut value', () => {
  it('names both ways to keep the value', () => {
    const d = diagnoseError(
      `[Pyreon] An <input type="range"> shows 100 instead of 150, because its limits changed after its value was written. In JSX, write type="range" on the element itself and not only in a spread. With h() or a compat package, call trackInputLimits() from '@pyreon/runtime-dom' once when the app starts.`,
    )
    expect(d?.cause).toContain('cuts its value')
    expect(d?.fix).toContain('type="range"')
    expect(d?.fix).toContain('trackInputLimits()')
  })

  it('does not match another message about an input', () => {
    expect(diagnoseError('An <input type="range"> has no label')?.fix ?? '').not.toContain('trackInputLimits')
  })
})

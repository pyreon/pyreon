/**
 * `.config()` accepts only options that do something. Types are erased, so the
 * contract is asserted with `@ts-expect-error`: the directive fails the
 * typecheck if the line under it stops being an error.
 */
import type { ComponentFn } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { CONFIG_KEYS } from '../constants'
import rocketstyle from '../init'

const Base: ComponentFn<{ id?: string }> = () => null

describe('.config() options', () => {
  it('has no `styled` option', () => {
    const Plain = rocketstyle()({ name: 'Plain', component: Base })
    // @ts-expect-error — removed: it never had an effect
    Plain.config({ styled: false })
    expect(CONFIG_KEYS).not.toContain('styled')
  })
})

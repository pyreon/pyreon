// @vitest-environment happy-dom
/** `<UserScope>` on its own. How the renderer takes its content off and builds it again is tested in runtime-dom. */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it } from 'vitest'
import { isNativeCompat } from '../compat-marker'
import { runWithHooks } from '../component'
import type { VNodeChild } from '../types'
import { UserScope } from '../user-scope'

let end = () => {}

function open(children?: VNodeChild): () => VNodeChild {
  const { vnode, hooks } = runWithHooks(UserScope, children === undefined ? {} : { children })
  end = () => {
    for (const fn of hooks.unmount ?? []) fn()
  }

  return vnode as () => VNodeChild
}

afterEach(() => {
  end()
  end = () => {}
})

describe('UserScope', () => {
  it('shows its children, and nothing without any', () => {
    expect(open('the header')()).toBe('the header')
    end()
    expect(open()()).toBeNull()
  })

  it('shows them again once the state of the user is cleared', async () => {
    const content = open('the header')
    const reset = resetScope('user')
    expect(content()).toBeNull()
    await reset
    expect(content()).toBe('the header')
  })

  it('does not follow a reset after it was unmounted', async () => {
    const content = open('the header')
    end()
    const reset = resetScope('user')
    expect(content()).toBe('the header')
    await reset
  })

  it('is mounted as it is in an app with a compat layer', () => {
    expect(isNativeCompat(UserScope)).toBe(true)
  })
})

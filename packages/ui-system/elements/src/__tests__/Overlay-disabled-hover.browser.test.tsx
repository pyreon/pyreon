/** @jsxImportSource @pyreon/core */
/** A disabled Overlay with `openOn="hover"` opens neither for the pointer nor for the keyboard. */
import { _rp } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Overlay } from '../Overlay'

const tip = (): Element | null => document.querySelector('#tip')

function mountTip(disabled: () => boolean) {
  const { container, unmount } = mountInBrowser(
    <div>
      <button id="before">before</button>
      <Overlay
        // As the compiler writes `disabled={disabled()}`.
        disabled={_rp(disabled) as never}
        openOn="hover"
        closeOn="hover"
        type="tooltip"
        hoverDelayMs={20}
        trigger={(t) => (
          <button ref={t.ref} id="save">
            Save
          </button>
        )}
      >
        {(c) => (
          <span ref={c.ref} id="tip">
            Saves a draft
          </span>
        )}
      </Overlay>
      <button id="after">after</button>
    </div>,
  )

  return { button: (id: string) => query<HTMLButtonElement>(container, `#${id}`), unmount }
}

describe('a disabled Overlay that opens on hover', () => {
  it('stays closed when the pointer is on the trigger and when Tab goes there', async () => {
    const { button, unmount } = mountTip(() => true)
    await userEvent.hover(button('save'))
    expect(tip()).toBeNull()
    button('before').focus()
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(button('save'))
    expect(tip()).toBeNull()
    unmount()
  })

  it('follows a signal: opens when it is enabled again', async () => {
    const disabled = signal(true)
    const { button, unmount } = mountTip(disabled)
    await userEvent.hover(button('save'))
    expect(tip()).toBeNull()
    disabled.set(false)
    await userEvent.hover(button('after'))
    await userEvent.hover(button('save'))
    expect(tip()).not.toBeNull()
    unmount()
  })

  it('closes as always when it was disabled while it was open', async () => {
    const disabled = signal(false)
    const { button, unmount } = mountTip(disabled)
    await userEvent.hover(button('save'))
    expect(tip()).not.toBeNull()
    disabled.set(true)
    await userEvent.hover(button('after'))
    await expect.poll(tip).toBeNull()
    await userEvent.hover(button('save'))
    expect(tip()).toBeNull()
    unmount()
  })
})

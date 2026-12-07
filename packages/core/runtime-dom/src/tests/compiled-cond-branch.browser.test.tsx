/**
 * `_cond` (the compiled conditional child) in real Chromium: a re-run with the
 * same truthiness keeps the branch, so a focused input keeps its identity,
 * typed value and focus; a flip swaps in the other branch before the
 * template's own `<!>` anchor. Built with the shape the compiler emits for
 *   <div class="card">{n() > 5 ? <label><input/></label> : <span>small</span>}</div>
 * (runtime-dom's tsconfig uses `jsx: preserve`, so browser tests here are
 * written against the emitted helpers).
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { _cond, _tpl } from '@pyreon/runtime-dom'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'

describe('_cond in a real browser', () => {
  it('keeps a focused input (identity, value, focus) on a same-truthiness change, swaps on a flip', async () => {
    const n = signal(6)
    const node = _tpl('<div class="card"><!></div>', (root) =>
      _cond(() => n() > 5, '<label><input class="big"></label>', '<span>small</span>', root, root.firstChild as Node, 1),
    )
    const { container, unmount } = mountInBrowser(node as unknown as VNodeChild)
    await flush()
    const input = container.querySelector('input') as HTMLInputElement
    input.focus()
    input.value = 'typed'
    n.set(7)
    await flush()
    expect(container.querySelector('input')).toBe(input)
    expect(input.value).toBe('typed')
    expect(document.activeElement).toBe(input)
    n.set(1)
    await flush()
    expect(container.querySelector('input')).toBeNull()
    expect(container.querySelector('span')?.textContent).toBe('small')
    unmount()
  })

  it('a component branch keeps its state on a same-truthiness change', async () => {
    let setups = 0
    function Panel() {
      setups++
      const clicks = signal(0)
      return h('button', { onClick: () => clicks.update((c) => c + 1) }, () => `clicks ${clicks()}`)
    }
    const n = signal(6)
    const node = _tpl('<div><!></div>', (root) =>
      _cond(() => n() > 5, () => h(Panel, null), null, root, root.firstChild as Node, 1),
    )
    const { container, unmount } = mountInBrowser(node as unknown as VNodeChild)
    await flush()
    const button = container.querySelector('button') as HTMLButtonElement
    button.click()
    await flush()
    n.set(9)
    await flush()
    expect(container.querySelector('button')).toBe(button)
    expect(button.textContent).toBe('clicks 1')
    expect(setups).toBe(1)
    unmount()
  })
})

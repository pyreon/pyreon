// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExampleCode } from '../example-code'
import DocsExample from '../example'
import { codeOf } from '../enhance'

afterEach(() => {
  document.body.innerHTML = ''
})

const show = (node: Parameters<typeof mount>[0]) => {
  const root = document.body.appendChild(document.createElement('div'))
  mount(node, root)

  return { root, button: root.querySelector<HTMLButtonElement>('.dx-example__toggle')! }
}

describe('the "Show code" button of a live example', () => {
  it('shows the file exactly as it is on disk, and the copy button copies that', async () => {
    const { root, button } = show(<DocsExample file="./examples/machine/toggle-on-off" />)
    expect(button.textContent).toBe('Show code')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(root.querySelector('.code-block')).toBeNull()

    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    await vi.waitFor(() => expect(root.querySelector('.code-block')).not.toBeNull(), { timeout: 10_000 })
    const source = readFileSync(join(import.meta.dirname, '../../examples/machine/toggle-on-off.tsx'), 'utf8').trimEnd()
    expect(codeOf(root.querySelector('.code-block__copy')!)).toBe(source)
    expect(root.querySelector('.code-block__filename')?.textContent).toBe('toggle-on-off.tsx')
    expect(root.querySelector('.dx-shiki span[style*="--shiki-dark"]')).not.toBeNull()

    button.click()
    expect(button.textContent).toBe('Show code')
    expect(root.querySelector('.code-block')).toBeNull()
  }, 20_000)

  it('loads once, only after the first click, and again after a failure', async () => {
    const load = vi.fn<() => Promise<{ html: string }>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ html: '<pre><code>x</code></pre>' })
    const { root, button } = show(<ExampleCode name="x.tsx" load={load} />)
    expect(load).not.toHaveBeenCalled()

    button.click()
    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded'))
    button.click()
    expect(root.querySelector('[role="alert"]')).toBeNull()
    button.click()
    await vi.waitFor(() => expect(root.querySelector('.code-block')).not.toBeNull())
    button.click()
    button.click()
    expect(root.querySelector('.code-block')).not.toBeNull()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a path with no file has no button', () => {
    expect(show(<DocsExample file="./examples/no-such-example" />).button).toBeNull()
  })
})

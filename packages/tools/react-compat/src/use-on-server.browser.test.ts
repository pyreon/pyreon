/** `use(promise)` on a page of the server, in a real browser. All other cases: `use-on-server-cases.ts` of `@pyreon/test-utils`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateRoot } from './dom'
import { jsx } from './jsx-runtime'
import { AskingPage, SENT } from './tests/fixtures/asking-form'

describe('use(promise), answered on the server and open in the browser', () => {
  let el: HTMLElement
  let end: () => void
  let answer: (name: string) => void
  const said = vi.fn()

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(said)
    vi.spyOn(console, 'warn').mockImplementation(said)
    el = document.body.appendChild(document.createElement('div'))
    el.innerHTML = SENT
    const name = new Promise<string>((yes) => {
      answer = yes
    })
    const root = hydrateRoot(el, jsx(AskingPage, { name }))
    end = () => root.unmount()
  })

  afterEach(() => {
    end()
    el.remove()
    vi.restoreAllMocks()
    said.mockReset()
  })

  it('the field stays with its text and its focus, and the button works', async () => {
    const input = el.querySelector('input')!
    const button = el.querySelector('b')!
    await userEvent.type(input, 'early')
    answer('Ann')
    await expect.poll(() => el.innerHTML).not.toContain('$')
    expect(el.textContent).toBe('0end')
    expect(el.querySelector('input')).toBe(input)
    expect(input.value).toBe('early')
    expect(document.activeElement).toBe(input)

    await userEvent.click(button)
    await expect.poll(() => el.textContent).toBe('1end')
    expect(el.querySelector('b')).toBe(button)
    expect(said).not.toHaveBeenCalled()
  })

  it('goes with the page while it waits', async () => {
    expect(el.textContent).toBe('0end')
    end()
    expect(el.textContent).toBe('')
    answer('Ann')
    await new Promise((done) => setTimeout(done, 20))
    expect(el.textContent).toBe('')
  })
})

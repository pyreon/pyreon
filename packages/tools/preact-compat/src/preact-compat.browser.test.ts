import type { ComponentFn } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Component, createElement, Fragment } from './index'

/**
 * Real-browser smoke test for `@pyreon/preact-compat`.
 *
 * Per the test-environment-parity rule (`pyreon/require-browser-smoke-test`),
 * every browser-categorized package must ship at least one
 * `*.browser.test.*` file. This catches regressions that happy-dom unit
 * tests can hide: importing the public API and mounting through Preact's
 * `h` shim in real Chromium.
 */
describe('@pyreon/preact-compat — browser smoke', () => {
  it('mounts a Preact-style element via createElement', () => {
    const vnode = createElement('div', { id: 'preact', class: 'shim' }, 'hello, preact')
    const { container, unmount } = mountInBrowser(vnode)
    const el = container.querySelector('#preact')!
    expect(el.textContent).toBe('hello, preact')
    expect(el.classList.contains('shim')).toBe(true)
    unmount()
    expect(document.getElementById('preact')).toBeNull()
  })

  it('mounts a Fragment with multiple children', () => {
    const vnode = createElement(
      Fragment,
      null,
      createElement('span', { id: 'a' }, 'A'),
      createElement('span', { id: 'b' }, 'B'),
    )
    const { container, unmount } = mountInBrowser(vnode)
    expect(container.querySelector('#a')?.textContent).toBe('A')
    expect(container.querySelector('#b')?.textContent).toBe('B')
    unmount()
  })

  it('a number as the value of a field becomes its text', () => {
    const { container, unmount } = mountInBrowser(
      createElement(
        'form',
        null,
        createElement('select', { value: 2 }, ...[1, 2, 3].map((value) => createElement('option', { value }, `no ${value}`))),
        createElement('textarea', { value: 3 }),
        createElement('button', { type: 'submit', value: 4 }, 'send'),
      ),
    )
    expect(container.querySelector('select')?.value).toBe('2')
    expect(container.querySelector('textarea')?.value).toBe('3')
    expect(container.querySelector('button')?.value).toBe('4')
    unmount()
  })

  it('keeps the nodes, the typed text and the focus while a class component renders again', async () => {
    let form!: Form
    class Form extends Component<object, { count: number }> {
      override state = { count: 0 }

      override componentDidMount() {
        form = this
      }

      override render() {
        const { count } = this.state

        return createElement(
          'form',
          null,
          count > 0 && createElement('b', null, `count ${count}`),
          createElement('input', { id: 'typed' }),
        )
      }
    }
    const { container, unmount } = mountInBrowser(
      createElement(Form as unknown as ComponentFn, null),
    )
    const input = container.querySelector('input')!
    input.focus()
    await userEvent.keyboard('hello')

    form.setState({ count: 1 })
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(container.querySelector('b')?.textContent).toBe('count 1')
    expect(container.querySelector('input')).toBe(input)
    expect(input.value).toBe('hello')
    expect(document.activeElement).toBe(input)
    unmount()
  })
})

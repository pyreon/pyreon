/** An element with content, kept in a variable, stays on the page when the expression that shows it runs again, also after a text. */
import { type ComponentFn, h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { mount } from '../index'
import { backends, evalApp } from './_compiled-app'

const page = (field: string): string => `function App() {
  const field = ${field}
  return <p>{count() > 0 ? field : 'Nothing yet'}</p>
}`

describe.each(backends)('an element in a variable, %s', (_name, compile) => {
  it.each(['<label>Note <input name="note" /></label>', '<label title={name()}>Note <input name="note" /></label>'])('stays with its focus: %s', (field) => {
    const count = signal(0)
    const App = evalApp(compile(page(field), 'client'), { count, name: signal('Your note') }) as ComponentFn
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(h(App, null), root)
    expect(root.textContent).toBe('Nothing yet')

    count.set(1)
    const input = root.querySelector('input')
    input?.focus()
    expect([input?.name, document.activeElement === input]).toEqual(['note', true])

    count.set(2)
    expect([root.querySelector('input') === input, document.activeElement === input]).toEqual([true, true])

    count.set(0)
    expect(root.innerHTML.replace(/<!--[^>]*-->/g, '')).toBe('<p>Nothing yet</p>')
    stop()
    root.remove()
  })
})

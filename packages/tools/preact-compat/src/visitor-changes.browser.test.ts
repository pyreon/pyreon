/** A visitor types before the page is hydrated (#5583): the field keeps it, and the app gets it. No compiler sees an app in Preact mode. */
import { hydrateRoot as startOfZero } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useState } from './hooks'
import { hydrate, render } from './index'
import { jsx } from './jsx-runtime'

// The first one runs before anything of the layer has started an app.
it.each([
  ['a Zero app or an island', startOfZero],
  [
    'hydrate()',
    (el: Element, app: ReturnType<typeof jsx>) => {
      hydrate(app, el)

      return () => render(null, el)
    },
  ],
] as const)('what a visitor typed before %s starts stays, and the app has it', async (_name, start) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<div><input value="a"><p>a</p></div>'
  const field = el.querySelector('input')!
  await userEvent.click(field)
  await userEvent.keyboard('b')
  function Name() {
    const [name, setName] = useState('a')

    return jsx('div', {
      children: [
        jsx('input', { value: name, onInput: (e: Event) => setName((e.target as HTMLInputElement).value) }),
        jsx('p', { children: name }),
      ],
    })
  }
  const end = start(el, jsx(Name, {}))
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  expect([el.querySelector('input') === field, field.value]).toEqual([true, 'ab'])
  end()
  el.remove()
})

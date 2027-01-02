/** A field and its text, as the build writes them, for the test in Chromium. `notes-page.test.tsx` keeps `NAME_SERVED` what a server sends. */
import { createSignal } from '../../index'
import { jsx } from '../../jsx-runtime'

export function Name() {
  const [name, setName] = createSignal('a')

  return jsx('div', {
    children: [
      jsx('input', { value: () => name(), onInput: (e: Event) => setName((e.target as HTMLInputElement).value) }),
      jsx('p', { children: () => name() }),
    ],
  })
}

export const NAME_SERVED = '<div><input value="a" /><p>a</p></div>'

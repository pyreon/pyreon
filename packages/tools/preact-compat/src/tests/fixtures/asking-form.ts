import { use } from '../../compat'
import { useState } from '../../hooks'
import { jsx, jsxs } from '../../jsx-runtime'

/** What the server sends for {@link AskingPage}. `server-render.test.ts` renders it, and Chromium takes it over. */
export const SENT = '<main><!--$--><form><input name="Ann" /><b>0</b></form><!--/$--><u>end</u></main>'

function Form({ name }: { name: Promise<string> }) {
  const [count, setCount] = useState(0)

  return jsxs('form', {
    children: [jsx('input', { name: use(name) }), jsx('b', { onClick: () => setCount(count + 1), children: count })],
  })
}

/** A form that waits for a name with `use(promise)`. */
export const AskingPage = ({ name }: { name: Promise<string> }) =>
  jsxs('main', { children: [jsx(Form, { name }), jsx('u', { children: 'end' })] })

/** @vitest-environment node */
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { Portal } from '../Portal'

/**
 * The compiler turns a prop that calls something into a getter, so `document`
 * in `DOMLocation` is only reached when the component reads the prop. Plain
 * `h()` evaluates it at the call and cannot show that.
 */
describe('compiled <Portal DOMLocation> on the server', () => {
  it.each(['document.getElementById("modals")', 'props.find()'])('does not read %s', async (location) => {
    expect(typeof document).toBe('undefined')
    const source = `function App(props) { return <main><Portal DOMLocation={${location}}><p>dialog</p></Portal>page</main> }`
    const { code } = transformJSX(source, 'app.tsx', { ssr: true, ssrTemplate: true })
    const scope: Record<string, unknown> = { ...core, ...server, Portal }
    const body = transformSync(code.replace(/^import[^\n]*\n/gm, ''), { loader: 'jsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' }).code
    const names = Object.keys(scope).filter((name) => name !== 'default')
    const App = new Function(...names, `${body}\nreturn App`)(...names.map((name) => scope[name])) as core.ComponentFn<{ find: () => unknown }>
    const find = () => {
      throw new Error('DOMLocation was read on the server')
    }
    expect(await server.renderToString(core.h(App, { find }))).toBe('<main>page</main>')
  })
})

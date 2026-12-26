/**
 * Mounted proof that a destructured props default of a Plain Mode component is
 * the ONE value JS gives it, live in what it reads. The text of the output is
 * locked by the compiler's `plain-props-kept.test.ts`.
 */
import { _rp, type ComponentFn, h, type Props } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { compilePlainModule } from './plain-harness'

const load = (component: string, scope: Record<string, unknown> = {}, ssr = false): ComponentFn =>
  compilePlainModule<{ C: ComponentFn }>(`import { state } from '@pyreon/core/plain'\nexport function C${component}`, ['C'], scope, { ssr }).exports.C

let unmount: (() => void) | undefined
let root: HTMLElement

function show(C: ComponentFn, props: Props = {}): HTMLElement {
  root = document.createElement('div')
  document.body.append(root)
  unmount = mount(h(C, props), root)

  return root
}

afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

describe('Plain Mode props defaults, mounted', () => {
  it('a default with a call runs once for a component, and gives every read the same value', () => {
    let made = 0
    const C = load(`({ id = createId() }) { return <p><label for={id}>x</label><input id={id} /></p> }`, {
      createId: () => `id-${++made}`,
    })
    const el = show(C)
    expect(el.querySelector('label')!.getAttribute('for')).toBe('id-1')
    expect(el.querySelector('input')!.id).toBe('id-1')
    unmount!()
    expect(show(C).querySelector('input')!.id).toBe('id-2')
    unmount!()
    expect(show(C, { id: 'given' }).querySelector('input')!.id).toBe('given')
    expect(made).toBe(2)
  })

  it('it follows what the call reads', () => {
    const locale = signal('en')
    const C = load(`({ label = t('save') }) { return <p title={label}>{label}</p> }`, {
      t: (key: string) => `${locale()}:${key}`,
    })
    const el = show(C)
    expect(el.innerHTML).toBe('<p title="en:save">en:save</p>')
    locale.set('cs')
    expect(el.innerHTML).toBe('<p title="cs:save">cs:save</p>')
  })

  it('an element default stands in every place that reads it, and comes back', () => {
    const open = signal(true)
    const C = load(`({ open, size = 'm', icon = <b class={size}>i</b> }) { return <p>{open ? icon : 'closed'}<i>{icon}</i></p> }`)
    const el = show(C, { open: _rp(() => open()) })
    const text = (): string => el.innerHTML.replace(/<!--.*?-->/g, '')
    expect(text()).toBe('<p><b class="m">i</b><i><b class="m">i</b></i></p>')
    open.set(false)
    expect(text()).toBe('<p>closed<i><b class="m">i</b></i></p>')
    open.set(true)
    expect(text()).toBe('<p><b class="m">i</b><i><b class="m">i</b></i></p>')
  })

  it('a handler default reads a prop that is declared after it', () => {
    const seen: string[] = []
    const C = load('({ size = 1, onClose = () => log(label), label = `Size ${size}` }) { return <button onClick={onClose}>x</button> }', {
      log: (v: string) => seen.push(v),
    })
    show(C).querySelector('button')!.click()
    expect(seen).toEqual(['Size 1'])
  })

  it('a prop that turns undefined shows the default, and a given one hides it again', () => {
    const items = signal<string[] | undefined>(['a'])
    const C = load(`({ items = ['none'] }) { return <ul>{items.map((x) => <li>{x}</li>)}</ul> }`)
    const el = show(C, { items: _rp(() => items()) })
    expect(el.textContent).toBe('a')
    items.set(undefined)
    expect(el.textContent).toBe('none')
    items.set(['b', 'c'])
    expect(el.textContent).toBe('bc')
  })
  it('the server makes the same one value, and the browser takes its markup over', async () => {
    let made = 0
    const component = `({ id = createId(), items = ['a'] }) { return <p id={id}>{id}:{items.join()}</p> }`
    const scope = { createId: () => `id-${++made}` }
    const html = await renderToString(h(load(component, scope, true), {}))
    expect(html.replace(/<!--.*?-->/g, '')).toBe('<p id="id-1">id-1:a</p>')
    made = 0
    root = document.createElement('div')
    root.innerHTML = html
    document.body.append(root)
    const p = root.querySelector('p')
    unmount = hydrateRoot(root, h(load(component, scope), {}))
    expect(root.querySelector('p')).toBe(p)
    expect(root.textContent).toBe('id-1:a')
    expect(made).toBe(1)
  })
})

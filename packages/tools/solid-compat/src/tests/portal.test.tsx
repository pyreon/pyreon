/** @jsxImportSource @pyreon/solid-compat */
/** `<Portal>`: the same steps on solid-js 1.9.21 leave the same page. */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { serverRenderers } from '@pyreon/test-utils/server'
import { createSignal, hydrate, Portal, type PortalProps, render, Show } from '../index'
import { jsx } from '../jsx-runtime'

let page: HTMLElement
let target: HTMLElement
let end = () => {}
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))
const html = (el: Element | ShadowRoot) => el.innerHTML.replace(/<!--.*?-->/g, '')

/** The hosts in `target`, each with what is in it. */
const hosts = () =>
  [...target.children].map((host) =>
    host.shadowRoot ? `${host.localName} shadow ${html(host.shadowRoot)}` : `${host.localName} ${html(host)}`,
  )

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
  target = document.body.appendChild(document.createElement('section'))
})

afterEach(() => {
  end()
  page.remove()
  target.remove()
  end = () => {}
})

const kinds: [string, PortalProps<boolean, boolean>, string][] = [
  ['a div', {}, 'div'],
  ['a shadow root', { useShadow: true }, 'div shadow'],
  ['a g', { isSVG: true }, 'g'],
]

describe('<Portal>', () => {
  it.each(kinds)('follows one expression in %s', async (_name, props, host) => {
    const [open, setOpen] = createSignal(true)
    end = render(() => <Portal mount={target} {...props}>{open() && <b>open</b>}</Portal>, page)
    const shown = [hosts()]
    for (const next of [false, true]) {
      setOpen(next)
      await later()
      shown.push(hosts())
    }
    expect(shown).toEqual([[`${host} <b>open</b>`], [`${host} `], [`${host} <b>open</b>`]])
  })

  it.each(kinds)('has one host, %s, however often its component renders', async (_name, props, host) => {
    let set!: (text: string) => void
    const Page = () => {
      const [text, setText] = createSignal('first')
      set = setText

      return (
        <Portal mount={target} {...props}>
          <b>{text()}</b>
        </Portal>
      )
    }
    end = render(() => <Page />, page)
    expect(hosts()).toEqual([`${host} <b>first</b>`])
    for (const text of ['second', 'third']) {
      set(text)
      await later()
    }
    expect([hosts(), page.textContent]).toEqual([[`${host} <b>third</b>`], ''])
    end()
    expect(hosts()).toEqual([])
  })

  it('goes with the branch it is in', () => {
    const open = signal(true)
    end = render(
      () => (
        <Show when={() => open()}>
          <Portal mount={target}>open</Portal>
        </Show>
      ),
      page,
    )
    expect(hosts()).toEqual(['div open'])
    open.set(false)
    expect(hosts()).toEqual([])
    open.set(true)
    expect(hosts()).toEqual(['div open'])
  })

  it.each(kinds)('hears a click in %s', (_name, props) => {
    let clicks = 0
    end = render(
      () => (
        <Portal mount={target} {...props}>
          <button onClick={() => clicks++}>go</button>
        </Portal>
      ),
      page,
    )
    const host = target.firstElementChild
    const content = (host?.shadowRoot ?? host)?.querySelector('button')
    content?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(clicks).toBe(1)
  })

  it('is at the end of the body without `mount`, and gives `ref` its host with the content', () => {
    const seen: unknown[] = []
    end = render(
      () => (
        <Portal ref={(host) => seen.push(host === document.body.lastElementChild, host.localName, html(host))}>
          <i>here</i>
        </Portal>
      ),
      page,
    )
    expect(seen).toEqual([true, 'div', '<i>here</i>'])
    // `push()` returns a number: it is no cleanup.
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    end()
    expect(said.mock.calls).toEqual([])
    said.mockRestore()
  })

  it('is in the body when `mount` is null, as an element that is not on the page', () => {
    end = render(() => <Portal mount={document.getElementById('not-there') as Node}>here</Portal>, page)
    expect(document.body.lastElementChild?.textContent).toBe('here')
  })

  it('has no host in the head', () => {
    const count = document.head.children.length
    end = render(
      () => (
        <Portal mount={document.head}>
          <meta name="portal" />
        </Portal>
      ),
      page,
    )
    expect(document.head.lastElementChild?.getAttribute('name')).toBe('portal')
    end()
    expect(document.head.children.length).toBe(count)
  })

  it.each(kinds)('keeps its host, %s, when the page around `mount` hydrates', (_name, props, host) => {
    page.innerHTML = '<main></main><section>own</section>'
    const around = query(page, 'section')
    end = hydrateRoot(page, [
      h('main', null, h(Portal, { mount: around, ...props }, h('b', null, 'in the host'))),
      h('section', null, () => 'own'),
    ])
    const el = around.firstElementChild
    expect([around.isConnected, el?.localName, html(el?.shadowRoot ?? el ?? around)]).toEqual([true, host.split(' ')[0], '<b>in the host</b>'])
    end()
    expect(around.childElementCount).toBe(0)
  })

  const App = () => (
    <p>
      before
      <Portal mount={target}>
        <b>content</b>
      </Portal>
      after
    </p>
  )

  it.each(serverRenderers(jsx))('is not in the answer of a server (%s)', async (_name, renderPage) => {
    const answer = await renderPage(App)
    expect(answer.replace(/<!--.*?-->/g, '')).toBe('<p>beforeafter</p>')
    expect(hosts()).toEqual([])
    const warn = vi.spyOn(console, 'warn')
    page.innerHTML = answer
    const paragraph = page.firstElementChild
    end = hydrate(() => <App />, page)
    expect([page.firstElementChild === paragraph, page.textContent, hosts()]).toEqual([true, 'beforeafter', ['div <b>content</b>']])
    expect(warn).not.toHaveBeenCalled()
  })

  it('gives `ref` the element for its kind', () => {
    expect(<Portal ref={(host) => void host.align} />).toBeTruthy()
    expect(<Portal useShadow ref={(host) => void host.shadowRoot.mode} />).toBeTruthy()
    expect(<Portal isSVG ref={(host) => void host.ownerSVGElement} />).toBeTruthy()
    // @ts-expect-error — a `<g>` has no `align`
    expect(<Portal isSVG ref={(host) => void host.align} />).toBeTruthy()
  })
})

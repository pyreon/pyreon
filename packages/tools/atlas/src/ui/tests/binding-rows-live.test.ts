/**
 * Named bindings against a REAL mounted preview.
 *
 * The model renders the selected component with LIVE values (see
 * ../live-args): a control edit updates the mounted component in place, and
 * its bindings fire. These mount `model.preview()` the way the canvas does —
 * inside a reactive child accessor — record a coverage session, edit a
 * control, and read the rows the panel renders. Before live values, every
 * edit re-mounted the component and every binding read "never fired".
 *
 * @vitest-environment happy-dom
 */
import { h, type VNodeChild } from '@pyreon/core'
import { computed, getReactiveGraph, type Signal, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbenchCatalog } from '../catalog'
import { createModel } from '../model'
import { bindingRows, bindingSummary } from '../binding-rows'
import { createCoverageSession } from '../reactive-coverage'

type Model = ReturnType<typeof createModel>

/** A button that reads `label` and `loading` inside its bindings — reactively. */
function Btn(props: Record<string, unknown>): VNodeChild {
  return h('button', { 'aria-busy': () => String(props.loading === true) }, () =>
    String(props.label),
  )
}

const catalog = (render?: WorkbenchCatalog['components'][number]['render']): WorkbenchCatalog => ({
  components: [
    {
      id: 'btn',
      name: 'Btn',
      group: 'g',
      controls: [
        { key: 'label', label: 'Label', type: 'text', default: 'Save' },
        { key: 'loading', label: 'Loading', type: 'bool', default: false },
        { key: 'wide', label: 'Wide', type: 'bool', default: false },
      ],
      render: render ?? ((p) => h(Btn, p)),
    },
  ],
})

/**
 * The canvas's shape: the theme provider's accessor (it reads
 * `previewTheme()`, as `PreviewTheme` does) around the preview's own. A write
 * to `canvas` mounts all of it anew.
 */
const host = (m: Model, canvas?: Signal<number>) =>
  h('div', null, () => {
    m.previewTheme()
    canvas?.()
    return h('section', null, () => m.preview())
  })

let stop: (() => void) | null = null
afterEach(() => {
  stop?.()
  stop = null
  document.body.innerHTML = ''
  history.replaceState(null, '', '/')
})

function setup(cat: WorkbenchCatalog, canvas?: Signal<number>) {
  const m = createModel(cat, {})
  const session = createCoverageSession()
  session.start()
  const el = document.createElement('div')
  document.body.appendChild(el)
  const dispose = mount(
    host(m, canvas),
    el,
  )
  stop = () => {
    dispose()
    session.stop()
  }
  const rows = () => bindingRows(getReactiveGraph(), m.previewScope(), cat.components[0]!.controls)
  return { m, el, rows }
}

describe('a control edit updates the preview in place', () => {
  it('lists the bindings uncovered, then covered after the control that drives one changes', () => {
    const { m, el, rows } = setup(catalog())
    const button = el.querySelector('button')!
    expect(button.textContent).toBe('Save')

    const before = rows()
    expect(before.map((r) => [r.name, r.status, r.fires])).toEqual([
      ['aria-busy ← loading', 'never', 0],
      ['text ← label', 'never', 0],
    ])
    expect(before.find((r) => r.name === 'text ← label')?.hint).toBe(
      'Change “Label” in Controls to exercise it.',
    )

    m.setValue('btn', 'label', 'Saved')
    // Same element, new text: updated, not re-mounted.
    expect(el.querySelector('button')).toBe(button)
    expect(button.textContent).toBe('Saved')

    const after = rows()
    expect(after.find((r) => r.name === 'text ← label')).toMatchObject({
      status: 'covered',
      fires: 1,
      mounts: 1,
    })
    // Only the binding that reads `label` fired: `aria-busy` reads `loading`.
    expect(after.find((r) => r.name === 'aria-busy ← loading')).toMatchObject({
      status: 'never',
      fires: 0,
    })

    m.setValue('btn', 'label', 'Saved again')
    expect(rows().find((r) => r.name === 'text ← label')?.fires).toBe(2)
  })

  it('follows a click in the preview: the component writes its own control, and its binding is covered', () => {
    const { el, rows } = setup(
      catalog((p, ctx) =>
        h('button', {
          'aria-pressed': () => String(p.wide),
          onClick: () => ctx.setValue('wide', !p.wide),
        }),
      ),
    )
    const button = el.querySelector('button')!
    const pressed = () => rows().find((r) => r.name === 'aria-pressed ← wide')
    expect(pressed()).toMatchObject({ status: 'never', fires: 0, mounts: 1 })
    button.click()
    expect(el.querySelector('button')).toBe(button)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(pressed()).toMatchObject({ status: 'covered', fires: 1, mounts: 1 })
    button.click()
    expect(pressed()?.fires).toBe(2)
  })

  it('an edit to a value equal to the last one is not an update', () => {
    const { m, rows } = setup(catalog())
    m.setValue('btn', 'label', 'Save')
    expect(rows().every((r) => r.fires === 0)).toBe(true)
  })

  it('the workbench around the preview is not reported as the component', () => {
    const { rows } = setup(catalog())
    // The wrapping <div> accessor (the canvas surface stand-in) is not a row.
    expect(rows().map((r) => r.element)).toEqual(['<button>', '<button>'])
  })
})

describe('a key the catalog render reads itself re-mounts the preview', () => {
  const branching = catalog((p) => h(p.wide ? 'section' : 'div', null, h(Btn, p)))

  /** Reads `wide` in its binding, or through a computed of its own. */
  const Direct = (props: Record<string, unknown>): VNodeChild =>
    h('i', { 'data-wide': () => String(props.wide) })
  const Derived = (props: Record<string, unknown>): VNodeChild => {
    const wide = computed(() => String(props.wide))
    return h('i', { 'data-wide': () => wide() })
  }

  it.each([
    ['directly', Direct],
    ['through a computed', Derived],
  ])('lists a binding that reads that key %s as rebuilt, with what to do about it', (_how, Reader) => {
    const { m, el, rows } = setup(catalog((p) => h(p.wide ? 'section' : 'div', null, h(Reader, p))))
    const wide = () => rows().find((r) => r.name === 'data-wide ← wide')
    expect(el.querySelector('div > i')?.getAttribute('data-wide')).toBe('false')
    expect(wide()).toMatchObject({ status: 'never', fires: 0, mounts: 1 })
    m.setValue('btn', 'wide', true)
    expect(el.querySelector('section > i')?.getAttribute('data-wide')).toBe('true')
    expect(wide()).toMatchObject({ status: 'rebuilt', fires: 0, mounts: 2 })
    expect(wide()?.hint).toContain('Changing `wide` re-mounts the preview')
    expect(wide()?.hint).toContain('Read it inside the JSX')
    expect(m.previewScope().remount.has('wide')).toBe(true)
  })

  it.each([
    ['before any edit', () => {}, 'never', 1],
    ['after the re-mount', (m: Model) => m.setValue('btn', 'wide', true), 'rebuilt', 2],
    [
      'after the canvas mounted the preview anew',
      (m: Model, canvas: Signal<number>) => {
        canvas.set(1)
        m.setValue('btn', 'wide', true)
      },
      'rebuilt',
      3,
    ],
  ] as const)('the preview, which reads that key too, is not in the list: %s', (_when, edit, status, mounts) => {
    const canvas = signal(0)
    const { m, rows } = setup(
      catalog((p) =>
        h(p.wide ? 'section' : 'div', null, h(Direct, p), h('b', null, () => String(p.label))),
      ),
      canvas,
    )
    edit(m, canvas)
    const list = rows()
    expect(list.map((r) => [r.name, r.element, r.status, r.fires, r.mounts]).sort()).toEqual([
      ['data-wide ← wide', '<i>', status, 0, mounts],
      ['text ← label', '<b>', 'never', 0, mounts],
    ])
    expect(bindingSummary(list).percent).toBe(0)
  })

  it('does not run a binding of the branch that goes away', () => {
    const seen: unknown[] = []
    const { m, el } = setup(
      catalog((p) =>
        p.label
          ? h('b', null, () => {
              seen.push(p.label)
              return String(p.label)
            })
          : h('i', null, 'nobody'),
      ),
    )
    m.setValue('btn', 'label', '')
    expect(el.querySelector('i')?.textContent).toBe('nobody')
    expect(el.querySelector('b')).toBeNull()
    expect(seen).toEqual(['Save'])
  })

  it('a binding rebuilt by such a re-mount without updating says so', () => {
    const { m, rows } = setup(branching)
    m.setValue('btn', 'wide', true)
    const text = rows().find((r) => r.name === 'text ← label')
    // Rebuilt by the `wide` re-mount, but `label` never changed: still "never".
    expect(text).toMatchObject({ status: 'never', mounts: 2 })
  })
})

describe('restartPreview', () => {
  it('clears the scope at once, and announces the next settled mount', async () => {
    const { m } = setup(catalog())
    await Promise.resolve()
    const mounts = m.previewMounts()
    const [old] = m.previewScope().mounts
    m.restartPreview()
    // The old mount is outside the new recording: never reported again.
    expect(m.previewScope().mounts).not.toContainEqual(old)
    await Promise.resolve()
    expect(m.previewMounts()).toBe(mounts + 1)
  })

  it('re-mounts with fresh values, so a recording that starts after the mount still sees the component', () => {
    const cat = catalog()
    const m = createModel(cat, {})
    const el = document.createElement('div')
    document.body.appendChild(el)
    const dispose = mount(
      host(m),
      el,
    )
    const session = createCoverageSession()
    session.start() // resets the graph: the mounted preview is now invisible to it
    stop = () => {
      dispose()
      session.stop()
    }
    const rows = () =>
      bindingRows(getReactiveGraph(), m.previewScope(), cat.components[0]!.controls)
    expect(rows()).toEqual([])
    const button = el.querySelector('button')
    m.restartPreview()
    expect(el.querySelector('button')).not.toBe(button)
    // ONE mount per restart: a stray second one counted every binding twice.
    expect(m.previewScope().mounts).toHaveLength(1)
    expect(
      rows()
        .map((r) => r.name)
        .sort(),
    ).toEqual(['aria-busy ← loading', 'text ← label'])
  })

  it('names the preview theme as a source once the provider re-mounts with it', () => {
    const m = createModel(catalog(), {})
    const cells = m.previewTheme()
    expect(m.previewTheme()).toBe(cells) // stable until a restart
    m.restartPreview()
    const next = m.previewTheme()
    expect(next).not.toBe(cells)
    const first = next.mode()
    m.dark.set(!m.dark.peek())
    expect(next.mode()).toBe(m.dark.peek() ? 'dark' : 'light')
    expect(next.mode()).not.toBe(first)
    expect(next.theme()).toBe(m.theme())
    const names = [...m.previewScope().context.values()].sort()
    // previewScope before any preview mounted: no scope yet, no context.
    expect(names).toEqual([])
  })

  it('theme: false re-mounts the component and keeps the theme provider (verify-browser)', () => {
    const { m, el } = setup(catalog())
    const cells = m.previewTheme()
    const button = el.querySelector('button')
    m.restartPreview({ theme: false })
    expect(m.previewTheme()).toBe(cells)
    expect(el.querySelector('button')).not.toBe(button)
  })

  it('reports the theme cells in the scope once the preview has mounted', () => {
    const { m } = setup(catalog())
    m.previewTheme()
    expect([...m.previewScope().context.values()].sort()).toEqual(['mode', 'theme'])
  })

  it('another component starts a fresh scope', () => {
    const cat: WorkbenchCatalog = {
      components: [
        ...catalog().components,
        { ...catalog().components[0]!, id: 'other', name: 'Other' },
      ],
    }
    const { m } = setup(cat)
    expect(m.previewScope().component).toBe('btn')
    m.selId.set('other')
    expect(m.previewScope()).toMatchObject({ component: 'other' })
    expect(m.previewScope().mounts).toHaveLength(1)
  })
})

describe('a production build', () => {
  // The reactive graph does not exist in production, so there is nothing to
  // scope — but live values must still update the preview in place, and a
  // render-time read must still re-mount it.
  it('updates in place and re-mounts on a render-time key, with an empty scope', () => {
    const prev = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      const cat = catalog((p) => h(p.wide ? 'section' : 'div', null, h(Btn, p)))
      const m = createModel(cat, {})
      const el = document.createElement('div')
      document.body.appendChild(el)
      stop = mount(
        host(m),
        el,
      )
      const button = el.querySelector('button')!
      m.setValue('btn', 'label', 'Saved')
      expect(el.querySelector('button')).toBe(button)
      expect(button.textContent).toBe('Saved')
      m.setValue('btn', 'wide', true)
      expect(el.querySelector('section > button')).not.toBeNull()
      m.previewTheme()
      const scope = m.previewScope()
      expect(scope.mounts).toEqual([])
      expect(scope.props.size).toBe(0)
      expect(scope.context.size).toBe(0)
    } finally {
      process.env.NODE_ENV = prev
    }
  })
})

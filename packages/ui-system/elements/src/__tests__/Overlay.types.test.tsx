/**
 * Compile-time lock: Overlay's `trigger` / `children` render-prop callbacks
 * receive a CONTEXTUAL type under strict TS.
 *
 * `Content` (the `render()` input) carries several function types, and a union
 * with more than one call signature gives an inline arrow no contextual type —
 * so `trigger={(t) => …}` failed with `TS7006: Parameter 't' implicitly has an
 * 'any' type`. These fixtures typecheck only while the renderer signatures are
 * the sole callable members of the prop unions (verified by reverting the fix:
 * `tsc` reports TS7006 on every `(t)` / `(c)` below).
 */
import { mount } from '@pyreon/runtime-dom'
import { Overlay } from '../index'
import type { ContentProps, TriggerProps } from '../Overlay/component'

describe('Overlay render-prop typing', () => {
  it('types trigger + content render-prop params (no implicit any)', () => {
    const inlineChildren = (
      <Overlay trigger={(t) => <button ref={t.ref}>{String(t.active)}</button>}>
        {(c) => <div ref={c.ref}>{String(c.align)}</div>}
      </Overlay>
    )
    const propChildren = (
      <Overlay
        trigger={(t) => <button ref={t.ref} onClick={() => t.showContent?.()} />}
        children={(c) => <div ref={c.ref} data-align-x={c.alignX} />}
      />
    )
    expect(inlineChildren).toBeTruthy()
    expect(propChildren).toBeTruthy()
  })

  it('names every ARIA prop that Overlay passes', () => {
    const overlay = (
      <Overlay
        type="tooltip"
        trigger={(t) => (
          <button
            ref={t.ref}
            aria-expanded={() => t['aria-expanded']}
            aria-haspopup={t['aria-haspopup']}
            aria-describedby={t['aria-describedby']}
          />
        )}
      >
        {(c) => <div ref={c.ref} role={c.role} id={c.id} aria-modal={c['aria-modal']} />}
      </Overlay>
    )
    expect(overlay).toBeTruthy()
  })

  it('passes what the types name, and nothing else', () => {
    // A name that is missing here or in the types is an error in one of the two halves of this test.
    const trigger: Record<keyof TriggerProps, true> = {
      ref: true,
      active: true,
      showContent: true,
      hideContent: true,
      'aria-expanded': true,
      'aria-haspopup': true,
      'aria-describedby': true,
    }
    const content: Record<keyof ContentProps, true> = {
      ref: true,
      active: true,
      showContent: true,
      hideContent: true,
      align: true,
      alignX: true,
      alignY: true,
      role: true,
      id: true,
      'aria-modal': true,
    }
    let got: { trigger: string[]; content: string[] } = { trigger: [], content: [] }
    const root = document.createElement('div')
    const unmount = mount(
      <Overlay
        type="modal"
        isOpen
        closeOn="manual"
        trigger={(t) => {
          got = { ...got, trigger: Object.keys(t) }

          return <button ref={t.ref} />
        }}
      >
        {(c) => {
          got = { ...got, content: Object.keys(c) }

          return <div ref={c.ref} />
        }}
      </Overlay>,
      root,
    )
    unmount()
    expect(got.trigger.filter((name) => name !== 'children').sort()).toEqual(Object.keys(trigger).sort())
    expect(got.content.filter((name) => name !== 'children').sort()).toEqual(Object.keys(content).sort())
  })

  it('still accepts components, accessors and static content', () => {
    const Btn = (p: { ref?: (n: HTMLElement | null) => void; active?: boolean }) => (
      <button ref={p.ref}>{String(p.active)}</button>
    )
    const component = <Overlay trigger={Btn}>{<div>static</div>}</Overlay>
    const accessor = <Overlay trigger={() => <button>x</button>}>{'text'}</Overlay>
    expect(component).toBeTruthy()
    expect(accessor).toBeTruthy()
  })
})

/**
 * cpseStyled SSR input-shape proof (node-env).
 *
 * The SSR serializer is proven separately (runtime-server `ssr.test.ts` —
 * `normalizeStyle` preserves `--` custom properties). This proves the OTHER
 * half: cpseStyled emits the right SSR INPUT — a value-agnostic shared class +
 * an inline custom-property style object carrying the converted value. The two
 * together = end-to-end SSR parity, without forcing a runtime-server dep into
 * unistyle.
 */
import { describe, expect, it } from 'vitest'
import { cpseVarName } from '../cpse'
import { cpseStyled } from '../cpse-styled'

interface CpseVNode {
  props: { class?: string; style?: Record<string, string>; id?: string }
}

describe('cpseStyled SSR input shape', () => {
  it('emits a shared class + inline --u var with the converted value', () => {
    const Box = cpseStyled('div')
    const vnode = Box({ styles: { padding: 36 }, id: 'x' }) as unknown as CpseVNode
    expect(typeof vnode.props.class).toBe('string')
    expect(vnode.props.class!.length).toBeGreaterThan(0)
    expect(vnode.props.style![cpseVarName('padding')]).toBe('2.25rem') // 36/16
    expect(vnode.props.id).toBe('x') // rest forwarded
  })

  it('two instances with distinct values share ONE class, carry distinct inline values', () => {
    const Box = cpseStyled('div')
    const a = Box({ styles: { padding: 8 } }) as unknown as CpseVNode
    const b = Box({ styles: { padding: 64 } }) as unknown as CpseVNode
    expect(a.props.class).toBe(b.props.class) // value-agnostic → same class
    const v = cpseVarName('padding')
    expect(a.props.style![v]).toBe('0.5rem')
    expect(b.props.style![v]).toBe('4rem')
  })
})

describe('cpseStyled input-shape edges', () => {
  it('gives another class where the rules differ, not only where the keys do', () => {
    const Box = cpseStyled('div')
    const classOf = (theme: Record<string, unknown>) =>
      (Box({ styles: theme } as never) as unknown as CpseVNode).props.class

    expect(classOf({ padding: 8, paddingTop: undefined })).toBe(classOf({ padding: 4 }))
    expect(classOf({ padding: 8, paddingTop: 4 })).not.toBe(classOf({ padding: 8, paddingTop: undefined }))
    // written as it is, so it is part of the rule
    expect(classOf({ color: 'var(--a)' })).not.toBe(classOf({ color: 'var(--b)' }))
    // the later key wins
    expect(classOf({ paddingLeft: 1, paddingInlineStart: 2 })).not.toBe(classOf({ paddingInlineStart: 2, paddingLeft: 1 }))
    expect(classOf({ padding: [8, 4], paddingTop: [null, 1] })).not.toBe(classOf({ padding: [8, 4], paddingTop: [null, null] }))
    // the same names with other widths
    const at = (sm: number) =>
      (Box({ styles: { gap: [1, 2] }, breakpoints: { xs: 0, sm } } as never) as unknown as CpseVNode).props.class
    expect(at(500)).not.toBe(at(600))
  })

  it('takes `extendCss` as text and as a function', () => {
    const Box = cpseStyled('div')
    const a = Box({ styles: { extendCss: 'color: red;' } }) as unknown as CpseVNode
    const b = Box({
      styles: { extendCss: (css: (s: TemplateStringsArray) => string) => css`color: red;` },
    } as never) as unknown as CpseVNode
    expect(a.props.class).toBeTruthy()
    expect(b.props.class).toBeTruthy()
  })

  it('a FUNCTION styles prop (dynamic accessor) resolves like the static form', () => {
    const Box = cpseStyled('div')
    const stat = Box({ styles: { padding: 36 } }) as unknown as CpseVNode
    const dyn = Box({ styles: () => ({ padding: 36 }) } as never) as unknown as CpseVNode
    expect(dyn.props.class).toBe(stat.props.class) // same value-agnostic class
    expect(dyn.props.style![cpseVarName('padding')]).toBe('2.25rem')
  })

  it('merges a user class after the value-agnostic class', () => {
    const Box = cpseStyled('div')
    const v = Box({ styles: { padding: 8 }, class: 'extra' } as never) as unknown as CpseVNode
    expect(v.props.class).toMatch(/ extra$/)
  })

  it('takes a list or an object as class, and keeps live props live', () => {
    const Box = cpseStyled('div')
    const generated = (Box({ styles: { padding: 8 } }) as unknown as CpseVNode).props.class
    const list = Box({ styles: { padding: 8 }, class: ['a', false, { b: true }] }) as unknown as CpseVNode
    expect(list.props.class).toBe(`${generated} a b`)

    let on = false
    const props = { styles: { padding: 8 } }
    Object.defineProperty(props, 'class', { enumerable: true, get: () => ({ on }) })
    Object.defineProperty(props, 'id', { enumerable: true, get: () => (on ? 'on' : 'off') })
    const live = Box(props) as unknown as CpseVNode
    expect([live.props.class, live.props.id]).toEqual([generated, 'off'])
    on = true
    expect([live.props.class, live.props.id]).toEqual([`${generated} on`, 'on'])
  })

  it('missing / empty styles produce NO class and NO vars (nothing to extract)', () => {
    const Box = cpseStyled('div')
    const none = Box({}) as unknown as CpseVNode
    expect(none.props.class).toBeUndefined()
    const empty = Box({ styles: {} }) as unknown as CpseVNode
    expect(empty.props.class).toBeUndefined()
    expect(Object.keys(empty.props.style ?? {})).toHaveLength(0)
  })

  it('an empty responsive array resolves to no class (responsive path, zero fragments)', () => {
    const Box = cpseStyled('div')
    const v = Box({ styles: { padding: [] } } as never) as unknown as CpseVNode
    expect(v.props.class).toBeUndefined()
  })

  it('forwards children into the rendered element', () => {
    const Box = cpseStyled('div')
    const v = Box({ styles: { padding: 8 }, children: 'hi' } as never) as unknown as {
      children: unknown[]
    }
    expect(v.children).toEqual(['hi'])
  })
})

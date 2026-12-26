/**
 * Row-plan replay hydration — the BAIL contract.
 *
 * This module is a fast path whose whole safety argument is "anything I do not
 * fully understand, I refuse". `buildRowPlan` returns null for every row shape
 * outside its supported grammar, and `replayRowPlan` returns null the moment a
 * row's real DOM disagrees with the plan built from row 0. The caller then
 * walks that row interpretively, byte-identically to before.
 *
 * So the tests that matter are the REFUSALS. A fast path that quietly accepts
 * a shape it cannot handle does not produce a slow page — it produces a wrong
 * one, and the failure surfaces far from here. Each bail below names the shape
 * it is protecting against.
 */
import { describe, expect, it } from 'vitest'
import { For, Fragment, h, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { buildRowPlan, replayRowPlan, tplAdoptVerify } from '../hydration-plan'
import { hydrateRoot } from '../hydrate'
import { _tpl } from '../template'
import { _setTplAdoptTarget, _tplAdoptDidConsume } from '../template-adopt'

/** A row shape the plan supports: element root, element + text children. */
const supportedRow = () =>
  h('li', { class: 'row' }, h('span', null, 'name'), h('em', null, 'meta'))

describe('buildRowPlan — the supported grammar', () => {
  it('plans a single element root with element and static-text children', () => {
    expect(buildRowPlan(supportedRow())).not.toBeNull()
  })

  it('plans a reactive-accessor text child (the `{() => sig()}` shape)', () => {
    const label = signal('a')
    expect(buildRowPlan(h('li', null, h('span', null, () => label())))).not.toBeNull()
  })

  it('plans an element with props on a nested node', () => {
    expect(
      buildRowPlan(h('li', null, h('a', { href: '/x', title: 't' }, 'go'))),
    ).not.toBeNull()
  })
})

describe('buildRowPlan — refuses every shape outside the grammar', () => {
  it('refuses a non-element root', () => {
    // A plan resolves nodes by child hops from a single root element; a bare
    // string or accessor root has no such anchor.
    expect(buildRowPlan('just text')).toBeNull()
    expect(buildRowPlan(null)).toBeNull()
    expect(buildRowPlan(() => 'accessor')).toBeNull()
  })

  it('refuses a COMPONENT root or child — its output shape is not knowable here', () => {
    const Row = () => h('li', null, 'x')
    expect(buildRowPlan(h(Row, null))).toBeNull()
    expect(buildRowPlan(h('li', null, h(Row, null)))).toBeNull()
  })

  it('refuses a fragment child — it contributes an unknown node count', () => {
    expect(buildRowPlan(h('li', null, h(Fragment, null, 'a', 'b')))).toBeNull()
  })

  it('refuses nested <For> / <Show> — their DOM extent is data-dependent', () => {
    expect(
      buildRowPlan(h('li', null, h(For, { each: [], by: (x: unknown) => String(x) }))),
    ).toBeNull()
    expect(buildRowPlan(h('li', null, h(Show, { when: true })))).toBeNull()
  })

  it('refuses innerHTML — the subtree is opaque to a structural plan', () => {
    expect(
      buildRowPlan(h('li', { dangerouslySetInnerHTML: { __html: '<b>x</b>' } })),
    ).toBeNull()
    expect(buildRowPlan(h('li', { innerHTML: '<b>x</b>' }))).toBeNull()
  })

  it('refuses <select> — its value must be applied AFTER children (PZ-09)', () => {
    expect(buildRowPlan(h('select', null, h('option', null, 'a')))).toBeNull()
  })

  it('refuses ADJACENT text children — the parser merges them into one node', () => {
    // Two text children serialize to a single SSR text node, so the plan's
    // per-child index arithmetic would be off by one for the rest of the row.
    // splitText is the interpretive path's job.
    expect(buildRowPlan(h('li', null, 'a', 'b'))).toBeNull()
    const s = signal('x')
    expect(buildRowPlan(h('li', null, 'a', () => s()))).toBeNull()
  })

  it('refuses an EMPTY text child — it produces no DOM node to hop over', () => {
    expect(buildRowPlan(h('li', null, '', h('span', null, 'x')))).toBeNull()
  })
})

describe('replayRowPlan — verifies the row before touching it', () => {
  function ssrRow(html: string): ChildNode {
    const host = document.createElement('ul')
    host.innerHTML = html
    return host.firstChild as ChildNode
  }

  it('adopts a row whose DOM matches the plan', () => {
    const plan = buildRowPlan(supportedRow())
    expect(plan).not.toBeNull()
    const first = ssrRow('<li class="row"><span>name</span><em>meta</em></li>')
    const cleanup = replayRowPlan(plan!, supportedRow(), first)
    expect(cleanup).not.toBeNull()
    cleanup?.()
  })

  it('BAILS when the row root tag disagrees with the plan', () => {
    // The invariant the whole fast path rests on: same renderItem, same shape.
    // A different tag means that assumption is already false for this row.
    const plan = buildRowPlan(supportedRow())
    const first = ssrRow('<div class="row"><span>name</span><em>meta</em></div>')
    expect(replayRowPlan(plan!, supportedRow(), first)).toBeNull()
  })

  it('BAILS when a nested tag that CARRIES A STEP disagrees', () => {
    const row = () => h('li', null, h('a', { href: '/x' }, 'go'))
    const plan = buildRowPlan(row())
    expect(plan).not.toBeNull()
    const first = ssrRow('<li><b href="/x">go</b></li>')
    expect(replayRowPlan(plan!, row(), first)).toBeNull()
  })

  it('BAILS when the node a step targets is missing entirely', () => {
    const row = () => h('li', null, h('a', { href: '/x' }, 'go'))
    const plan = buildRowPlan(row())
    const first = ssrRow('<li></li>')
    expect(replayRowPlan(plan!, row(), first)).toBeNull()
  })

  it('a mismatch where nothing is bound is a bail too', () => {
    // The server can have rendered this one row through another branch: what no step binds would stay as the server sent it.
    const plan = buildRowPlan(supportedRow())
    for (const html of [
      '<li class="row"><b>name</b><em>meta</em></li>',
      '<li class="row"><span>other</span><em>meta</em></li>',
      '<li class="row"><span>name</span><em>meta</em><i></i></li>',
      '<li class="row"><span>name</span><em>meta<i></i></em></li>',
      '<li class="row"><span>name</span></li>',
    ]) expect(replayRowPlan(plan!, supportedRow(), ssrRow(html)), html).toBeNull()
  })

  it('ADOPTS a SOLE accessor child from its bare text (markers elided)', () => {
    // An accessor that is its element's ONLY child is SSR-emitted without
    // range markers — the `<span>` tag boundary already delimits the extent
    // (see `soleAccessorChild` in @pyreon/runtime-server). So the bare-text
    // shape is the CORRECT server output for this row, and it adopts.
    const label = signal('a')
    const row = () => h('li', null, h('span', null, () => label()))
    const plan = buildRowPlan(row())
    expect(plan).not.toBeNull()
    const first = ssrRow('<li><span>a</span></li>')
    const cleanup = replayRowPlan(plan!, row(), first)
    expect(cleanup).not.toBeNull()
    // The binding landed on the adopted node: a signal write patches in place.
    label.set('b')
    expect((first as Element).querySelector('span')!.textContent).toBe('b')
    cleanup!()
  })

  it('BAILS when a SOLE accessor slot is not a lone text node', () => {
    // This is the invariant the marker triplet used to enforce and that the
    // elided form must still state: the slot must BE a text node. A row whose
    // accessor rendered nothing (no node) or a VNode (an element) diverges
    // from the recorded shape, and binding it would write `.data` on the wrong
    // node — so it bails to the interpretive walk.
    const label = signal('a')
    const row = () => h('li', null, h('span', null, () => label()))
    const plan = buildRowPlan(row())
    expect(plan).not.toBeNull()
    expect(replayRowPlan(plan!, row(), ssrRow('<li><span></span></li>'))).toBeNull()
    expect(replayRowPlan(plan!, row(), ssrRow('<li><span><b>a</b></span></li>'))).toBeNull()
    expect(replayRowPlan(plan!, row(), ssrRow('<li><span>a<i>x</i></span></li>'))).toBeNull()
  })

  it('BAILS when a NON-sole reactive text child lacks its SSR marker pair', () => {
    // An accessor with siblings keeps its markers — there the tag boundary
    // does NOT delimit it, so without the pair there is no bounded region and
    // guessing would bind the wrong node.
    const label = signal('a')
    const row = () => h('li', null, h('span', null, () => label(), h('b', null, 'x')))
    const plan = buildRowPlan(row())
    expect(plan).not.toBeNull()
    // Marked (correct) SSR for this shape adopts…
    const marked = ssrRow('<li><span><!--$-->a<!--/$--><b>x</b></span></li>')
    const ok = replayRowPlan(plan!, row(), marked)
    expect(ok).not.toBeNull()
    ok!()
    // …while the same bytes WITHOUT the pair have no bounded region → bail.
    expect(replayRowPlan(plan!, row(), ssrRow('<li><span>a<b>x</b></span></li>'))).toBeNull()
  })
})

describe('tplAdoptVerify — template adoption for the compiled _tpl path', () => {
  function tplOf(html: string): HTMLTemplateElement {
    const tpl = document.createElement('template')
    tpl.innerHTML = html
    return tpl
  }
  function targetOf(html: string): Element {
    const host = document.createElement('div')
    host.innerHTML = html
    return host.firstElementChild as Element
  }

  it('refuses when the target tag disagrees with the template root', () => {
    // The cheapest possible gate, checked before any signature work.
    const html = '<p class="x">hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<div class="x">hi</div>'))).toBe(false)
  })

  it('refuses an empty template — there is no root to compare against', () => {
    expect(tplAdoptVerify(tplOf(''), '', targetOf('<p>hi</p>'))).toBe(false)
  })

  it('adopts a target whose structure matches the template', () => {
    const html = '<p class="x">hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf(html))).toBe(true)
  })

  it('re-proves an ELIDED sole-text slot on every REPLAYED row', () => {
    // A compiled dynamic sole-child slot bakes a ' ' placeholder in the
    // template, and SSR emits the rendered text bare (markers elided). Row 1
    // takes the full verify; rows 2..N take the positional replay, which no
    // longer has a marker triplet to check — so the invariant "this slot is a
    // lone text node" must be stated there, or the compiled bind's
    // `.firstChild` ref lands on null (value rendered empty) or an element
    // (value rendered a VNode) and writes `.data` on the wrong node.
    const html = '<a class="c"> </a>'
    const tpl = tplOf(html)
    // Row 1 — full verify + plan build.
    expect(tplAdoptVerify(tpl, html, targetOf('<a class="c">L1</a>'))).toBe(true)
    // Rows 2..N — positional replay against that plan.
    expect(tplAdoptVerify(tpl, html, targetOf('<a class="c">L2</a>'))).toBe(true)
    // An EMPTY slot (the accessor rendered '') is NOT a divergence — SSR
    // legitimately emits no node there. The verifier materializes the text
    // node the compiled bind writes into, exactly as the marker path did for
    // an empty `<!--$--><!--/$-->` range, so an often-empty column keeps
    // adopting instead of dropping every such row to the interpretive walk.
    const empty = targetOf('<a class="c"></a>')
    expect(tplAdoptVerify(tpl, html, empty)).toBe(true)
    expect(empty.firstChild?.nodeType).toBe(3)
    expect(empty.firstChild?.nodeValue).toBe('')
    // …and rows whose slot holds ELEMENTS never replay unverified: the full
    // verify admits them (#4385) with a parked placeholder as the element's first
    // child, so the bind's `.firstChild` ref lands on a text node and the
    // binding adopts the server content through the slot hydrator.
    for (const shape of ['<a class="c"><b>L</b></a>', '<a class="c">L<i>x</i></a>']) {
      const el = targetOf(shape)
      const server = [...el.childNodes]
      expect(tplAdoptVerify(tpl, html, el)).toBe(true)
      expect(el.firstChild?.nodeType).toBe(3)
      expect(el.firstChild?.nodeValue).toBe('')
      expect([...el.childNodes].slice(1)).toEqual(server)
    }
  })

  it('a template with a declared mount hole never takes the short compare', () => {
    // It knows no hole cursors: taken over by it, the compiled bind would have
    // none, and `_mountChild` would append a second copy of the component
    // beside the server's. `<For>` rows CAN carry a hole (a renderItem that
    // renders a component child).
    //
    // Dropping the refusal has no behavioural symptom in a shape-only test, so
    // the assertion is the COUNTER.
    const g = globalThis as {
      __pyreon_count__?: ((name: string, n?: number) => void) | undefined
    }
    const prev = g.__pyreon_count__
    let short = 0
    g.__pyreon_count__ = (name) => {
      if (name === 'runtime.tpl.adoptSameShape') short++
    }
    // Driven through `_tpl` rather than `tplAdoptVerify` directly, because the
    // marker is stripped and registered when the TEMPLATE is parsed — a
    // hand-built `<template>` never goes through that, so it would carry
    // `data-pyreon-hole` as an ordinary static attribute and bail on the
    // attribute gate instead (the safe direction, but not the path under test).
    const scratch = document.createElement('div')
    scratch.innerHTML = '<i>x</i>'
    document.body.appendChild(scratch)
    hydrateRoot(scratch, h('i', null, 'x'))() // registers the verifier + hydrator
    try {
      const hole = '<ul class="l" data-pyreon-hole></ul>'
      for (const row of ['<ul class="l"><li>a</li></ul>', '<ul class="l"><li>b</li></ul>']) {
        _setTplAdoptTarget(targetOf(row))
        _tpl(hole, () => null)
        expect(_tplAdoptDidConsume()).toBe(true)
      }
      expect(short).toBe(0)

      // The same without a hole does, so the refusal is scoped to holes.
      const plain = '<ul class="l"></ul>'
      _setTplAdoptTarget(targetOf(plain))
      _tpl(plain, () => null)
      expect(_tplAdoptDidConsume()).toBe(true)
      expect(short).toBe(1)
    } finally {
      g.__pyreon_count__ = prev
      _setTplAdoptTarget(null)
      scratch.remove()
    }
  })

  it('normalizes an SSR <!--$-->…<!--/$--> triplet out of the adopted target', () => {
    // The markers bound a reactive text region server-side; once adopted they
    // are noise, and leaving them would shift every later child index.
    const html = '<p>hi</p>'
    const target = targetOf('<p><!--$-->hi<!--/$--></p>')
    const ok = tplAdoptVerify(tplOf(html), html, target)
    if (ok) expect(target.innerHTML).not.toContain('<!--$-->')
  })
})

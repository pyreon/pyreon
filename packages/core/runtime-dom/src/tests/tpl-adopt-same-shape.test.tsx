/**
 * Compiled-template adoption: what the two compares of `tplAdoptVerify` accept.
 *
 * A server element may only be bound by a compiled template when it is what a
 * clone of the template would be. `sameShape` asks that in one pass: the rows
 * of a list come one by one, and each is compared in full, because the server
 * can have rendered one of them through another branch. What it does not cover
 * goes to the full verify, which also prepares slots, holes and declared
 * innerHTML.
 *
 * A wrong `false` costs an adoption; a wrong `true` costs the page: the bind
 * writes to the wrong node, or the server's content stays. So the shapes that
 * must be refused are paired with those that must be accepted.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { tplAdoptVerify } from '../hydration-plan'
import { _beginParkBatch, _endParkBatch, _takeParked } from '../parked-text'

type CountSink = { __pyreon_count__?: ((name: string, n?: number) => void) | undefined }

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

/** Is the target taken over, and by the short compare? */
function verdict(tpl: HTMLTemplateElement, html: string, target: Element): 'short' | 'full' | false {
  const g = globalThis as CountSink
  const prev = g.__pyreon_count__
  let short = false
  g.__pyreon_count__ = (name) => {
    if (name === 'runtime.tpl.adoptSameShape') short = true
  }
  try {
    return tplAdoptVerify(tpl, html, target) && (short ? 'short' : 'full')
  } finally {
    g.__pyreon_count__ = prev
  }
}

// A compiled element with a static child plus a NON-sole dynamic text slot:
// the template bakes a placeholder space, and SSR emits the rendered value
// wrapped in its `<!--$-->…<!--/$-->` range because the tag boundary alone
// cannot delimit it.
const TRIPLET_HTML = '<p><b>x</b> </p>'
const row = (v: string) => `<p><b>x</b><!--$-->${v}<!--/$--></p>`

let tpl: HTMLTemplateElement

beforeEach(() => {
  tpl = tplOf(TRIPLET_HTML)
})

describe('a row is compared in full', () => {
  const of = (html: string) => verdict(tpl, TRIPLET_HTML, targetOf(html))

  it('takes the first row and every later one', () => {
    for (const value of ['a', 'b', 'c']) expect(of(row(value))).toBe('short')
  })

  it('normalizes the slot so the compiled bind finds its text FIRST', () => {
    // The compiled ref is `el.firstChild`. Adoption removes the OPEN marker so
    // the text shifts into that position; the close is left as an inert
    // trailing comment rather than paying a second mutation to move the text.
    for (const value of ['v1', 'v2']) {
      const t = targetOf(row(value))
      expect(verdict(tpl, TRIPLET_HTML, t)).toBe('short')
      const slot = t.querySelector('b')!.nextSibling
      expect(slot?.nodeType, 'the slot resolves to a TEXT node').toBe(3)
      expect(slot?.nodeValue).toBe(value)
    }
  })

  it('leaves an EMPTY slot to the full verify, and takes a bare text', () => {
    // A column that renders '' on some rows emits `<!--$--><!--/$-->` with no
    // node between: the full verify creates the node the bind writes into.
    expect(of('<p><b>x</b><!--$--><!--/$--></p>')).toBe('full')
    expect(of('<p><b>x</b>bare</p>')).toBe('short')
  })

  it.each([
    ['another tag where nothing is bound', '<p><i>x</i><!--$-->v<!--/$--></p>'],
    ['another fixed text', '<p><b>y</b><!--$-->v<!--/$--></p>'],
    ['the static prefix missing', '<p><!--$-->v<!--/$--></p>'],
    ['an element more in front of the slot', '<p><em>n</em><b>x</b><!--$-->v<!--/$--></p>'],
    ['an element more behind the slot', '<p><b>x</b><!--$-->v<!--/$--><em>n</em></p>'],
    ['an element more inside', '<p><b>x<i></i></b><!--$-->v<!--/$--></p>'],
    ['another tag at the root', '<div><b>x</b><!--$-->v<!--/$--></div>'],
    ['an element in the slot', '<p><b>x</b><!--$--><i>e</i><!--/$--></p>'],
  ])('refuses %s, after a row that matched too', (_, html) => {
    expect(of(row('first'))).toBe('short')
    expect(of(html)).toBe(false)
    expect(of(row('last')), 'a refusal is of that row alone').toBe('short')
  })

  it('leaves a refused row as it was', () => {
    const t = targetOf('<p><b>x</b><!--$-->v<!--/$--><em>n</em></p>')
    const before = t.innerHTML
    expect(verdict(tpl, TRIPLET_HTML, t)).toBe(false)
    expect(t.innerHTML).toBe(before)
  })

  it.each([
    ['class', '<p class="a"><b class="on">x</b></p>', '<p class="a"><b class="off">x</b></p>'],
    ['another attribute', '<p><b data-k="1">x</b></p>', '<p><b data-k="2">x</b></p>'],
    ['the class of an SVG element', '<svg><g class="on"></g></svg>', '<svg><g class="off"></g></svg>'],
    ['a fixed text beside a dynamic one', '<p>yes<b></b> </p>', '<p>no<b></b><!--$-->v<!--/$--></p>'],
  ])('compares %s', (_, html, other) => {
    const t = tplOf(html)
    expect(verdict(t, html, targetOf(html))).toBe('short')
    expect(verdict(t, html, targetOf(other))).toBe(false)
  })
})

describe('what the short compare takes, the full verify takes, with the same result', () => {
  // The full verify alone is reached through a decorated root, whose own class and style it does not compare: none here.
  const TEMPLATES = [
    '<p><b>x</b> </p>', '<p> <b>x</b></p>', '<p><b>x</b> <i>y</i> </p>', '<p> </p>', '<p></p>', '<p>a<b></b>b</p>',
    '<tr><td></td><td><a class="c"> </a></td><td class="d"></td></tr>', '<p>a<b> </b> </p>',
  ]
  const PARTS = ['', 'a', 'x', ' ', '<b>x</b>', '<b></b>', '<b> </b>', '<i>y</i>', '<!--$-->v<!--/$-->', '<!--$--><!--/$-->', '<!--$--><i>y</i><!--/$-->', '<!--k:1-->', 'b']

  it('over every combination of three parts', () => {
    const threes = PARTS.flatMap((a) => PARTS.flatMap((b) => PARTS.map((c) => a + b + c)))
    let short = 0
    for (const html of TEMPLATES.filter((t) => t.startsWith('<p'))) {
      const t = tplOf(html)
      for (const inside of threes) {
        const server = `<p>${inside}</p>`
        const one = targetOf(server)
        if (verdict(t, html, one) !== 'short') continue
        short++
        const other = targetOf(server)
        _beginParkBatch()
        expect(tplAdoptVerify(t, html, other, true), `${html} over ${server}`).toBe(true)
        expect(_endParkBatch(null), `${html} over ${server}`).toBeNull()
        expect(one.outerHTML, `${html} over ${server}`).toBe(other.outerHTML)
      }
    }
    expect(short).toBeGreaterThan(50)
  })
})

describe('a sole-child slot has its own invariant, re-proved per row', () => {
  const SOLE_HTML = '<a class="c"> </a>'
  let soleTpl: HTMLTemplateElement

  beforeEach(() => {
    soleTpl = tplOf(SOLE_HTML)
  })

  const seed = () => tplAdoptVerify(soleTpl, SOLE_HTML, targetOf('<a class="c">L1</a>'))

  it('adopts successive rows', () => {
    expect(seed()).toBe(true)
    expect(tplAdoptVerify(soleTpl, SOLE_HTML, targetOf('<a class="c">L2</a>'))).toBe(true)
  })

  it('the full verify parks a sole slot holding an element for the binding (#4385)', () => {
    seed()
    const el = targetOf('<a class="c"><b>L</b></a>')
    const server = [...el.childNodes]
    expect(tplAdoptVerify(soleTpl, SOLE_HTML, el)).toBe(true)
    // The compiled `.firstChild` ref lands on the parked placeholder, never on
    // server content; the server nodes stay for the binding to adopt.
    expect(el.firstChild?.nodeType).toBe(3)
    expect(el.firstChild?.nodeValue).toBe('')
    expect([...el.childNodes].slice(1)).toEqual(server)
  })

  it('the full verify parks a sole slot with a TRAILING sibling for the binding (#4385)', () => {
    seed()
    const el = targetOf('<a class="c">L<i>x</i></a>')
    const server = [...el.childNodes]
    expect(tplAdoptVerify(soleTpl, SOLE_HTML, el)).toBe(true)
    // The compiled `.firstChild` ref lands on the parked placeholder, never on
    // server content; the server nodes stay for the binding to adopt.
    expect(el.firstChild?.nodeType).toBe(3)
    expect(el.firstChild?.nodeValue).toBe('')
    expect([...el.childNodes].slice(1)).toEqual(server)
  })

  it('the full verify parks a sole slot with a LEADING sibling for the binding (#4385)', () => {
    seed()
    const el = targetOf('<a class="c"><i>x</i>L</a>')
    const server = [...el.childNodes]
    expect(tplAdoptVerify(soleTpl, SOLE_HTML, el)).toBe(true)
    // The compiled `.firstChild` ref lands on the parked placeholder, never on
    // server content; the server nodes stay for the binding to adopt.
    expect(el.firstChild?.nodeType).toBe(3)
    expect(el.firstChild?.nodeValue).toBe('')
    expect([...el.childNodes].slice(1)).toEqual(server)
  })

  it('lets the full verify materialize an EMPTY sole slot', () => {
    // Row rendered '' — no node at all. The short compare declines, and the full
    // verify creates one and adopts.
    seed()
    const t = targetOf('<a class="c"></a>')
    expect(tplAdoptVerify(soleTpl, SOLE_HTML, t)).toBe(true)
    expect(t.firstChild?.nodeType).toBe(3)
    expect(t.firstChild?.nodeValue).toBe('')
  })
})

describe('a template that is not one element, or another one', () => {
  it('refuses a target whose tag differs from the template root', () => {
    const html = '<p class="x">hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<div class="x">hi</div>'))).toBe(false)
  })

  it('refuses an EMPTY template — there is no root to compare', () => {
    expect(tplAdoptVerify(tplOf(''), '', targetOf('<p>hi</p>'))).toBe(false)
  })

  it('refuses a template whose root is not an element', () => {
    expect(tplAdoptVerify(tplOf('just text'), 'just text', targetOf('<p>hi</p>'))).toBe(false)
  })

  it('adopts a fully static match', () => {
    const html = '<p class="x">hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf(html))).toBe(true)
  })

  it('refuses when a STATIC attribute the template bakes is absent', () => {
    // A baked attribute is part of the skeleton. A server node missing it was
    // rendered from different source, and adopting it would leave the page
    // describing markup the client never produced.
    const html = '<p class="x">hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p>hi</p>'))).toBe(false)
  })

  it('refuses when a baked static TEXT differs', () => {
    const html = '<p>hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p>bye</p>'))).toBe(false)
  })

  it('refuses when the target has EXTRA element children', () => {
    const html = '<p><b>a</b></p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p><b>a</b><i>b</i></p>'))).toBe(false)
  })

  it('refuses when the target is MISSING an element child', () => {
    const html = '<p><b>a</b><i>b</i></p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p><b>a</b></p>'))).toBe(false)
  })

  it('refuses a DEEP structural difference, not just a shallow one', () => {
    const html = '<p><b><i>x</i></b></p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p><b><em>x</em></b></p>'))).toBe(false)
  })

  it('adopts a deep match', () => {
    const html = '<p><b><i>x</i></b></p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf(html))).toBe(true)
  })
})

describe('the FULL verify scans the server markers before adopting', () => {
  // Its job is to prove the range structure is what the compiled bind assumes;
  // every refusal below is a shape where the bind would resolve a reference to
  // the wrong node and write into it.

  it('adopts a well-formed triplet', () => {
    // The control.
    expect(tplAdoptVerify(tplOf(TRIPLET_HTML), TRIPLET_HTML, targetOf(row('v')))).toBe(true)
  })

  it('adopts an EMPTY triplet and materializes the text', () => {
    const t = targetOf('<p><b>x</b><!--$--><!--/$--></p>')
    expect(tplAdoptVerify(tplOf(TRIPLET_HTML), TRIPLET_HTML, t)).toBe(true)
    expect(t.querySelector('b')!.nextSibling?.nodeType, 'a node to write into').toBe(3)
  })

  it('REFUSES an open marker with nothing after it', () => {
    // A truncated stream. The extent is unbounded, so nothing downstream can
    // be positioned.
    expect(tplAdoptVerify(tplOf(TRIPLET_HTML), TRIPLET_HTML, targetOf('<p><b>x</b><!--$--></p>'))).toBe(
      false,
    )
  })

  it('REFUSES a triplet whose close is a DIFFERENT comment', () => {
    expect(
      tplAdoptVerify(
        tplOf(TRIPLET_HTML),
        TRIPLET_HTML,
        targetOf('<p><b>x</b><!--$-->v<!--pyreon--></p>'),
      ),
    ).toBe(false)
  })

  it('REFUSES a triplet followed immediately by TEXT', () => {
    // The parser-merge seam: a text node touching the range makes the
    // boundary between "this binding\'s value" and "the next sibling" unknowable
    // without a split the verify does not perform.
    expect(
      tplAdoptVerify(
        tplOf(TRIPLET_HTML),
        TRIPLET_HTML,
        targetOf('<p><b>x</b><!--$-->v<!--/$-->tail</p>'),
      ),
    ).toBe(false)
  })

  it('REFUSES an EMPTY triplet followed immediately by text', () => {
    expect(
      tplAdoptVerify(
        tplOf(TRIPLET_HTML),
        TRIPLET_HTML,
        targetOf('<p><b>x</b><!--$--><!--/$-->tail</p>'),
      ),
    ).toBe(false)
  })

  it('REFUSES a triplet PRECEDED immediately by text', () => {
    // Same seam on the other side.
    expect(
      tplAdoptVerify(
        tplOf(TRIPLET_HTML),
        TRIPLET_HTML,
        targetOf('<p><b>x</b>lead<!--$-->v<!--/$--></p>'),
      ),
    ).toBe(false)
  })

  it('REFUSES an ORPHAN close marker', () => {
    // A `/$` with no opener means the range this element belongs to started
    // somewhere the walk never saw.
    expect(
      tplAdoptVerify(tplOf(TRIPLET_HTML), TRIPLET_HTML, targetOf('<p><b>x</b><!--/$--></p>')),
    ).toBe(false)
  })

  it('REFUSES a FOREIGN marker inside the element', () => {
    // A `<For>` block\'s `k:`/`pyreon-for` markers, or an async component\'s
    // `$pas`, inside a row means this element is not the flat shape the
    // template describes — its children belong to another owner.
    for (const marker of ['k:1', 'pyreon-for', '$pas']) {
      expect(
        tplAdoptVerify(
          tplOf(TRIPLET_HTML),
          TRIPLET_HTML,
          targetOf(`<p><b>x</b><!--${marker}-->v</p>`),
        ),
        marker,
      ).toBe(false)
    }
  })

  it('REFUSES a triplet holding an ELEMENT', () => {
    expect(
      tplAdoptVerify(
        tplOf(TRIPLET_HTML),
        TRIPLET_HTML,
        targetOf('<p><b>x</b><!--$--><i>e</i><!--/$--></p>'),
      ),
    ).toBe(false)
  })

  it('adopts a static element carrying ONE bare text where the template has one', () => {
    const html = '<p>hi</p>'
    expect(tplAdoptVerify(tplOf(html), html, targetOf('<p>hi</p>'))).toBe(true)
  })

  it('REFUSES a static element with MORE texts than the template describes', () => {
    // The template says one text; the server produced two. That is a
    // structural divergence, not a formatting difference.
    const html = '<p>hi</p>'
    const host = document.createElement('div')
    host.innerHTML = '<p>hi</p>'
    const p = host.firstElementChild!
    p.appendChild(document.createTextNode('extra'))
    expect(tplAdoptVerify(tplOf(html), html, p)).toBe(false)
  })

  it('scans NESTED elements, not just the root', () => {
    // The verify recurses. A malformed range one level down is exactly as
    // fatal as one at the top, and a root-only check would adopt it.
    const html = '<p><span><b>x</b> </span></p>'
    expect(
      tplAdoptVerify(tplOf(html), html, targetOf('<p><span><b>x</b><!--$-->v<!--/$--></span></p>')),
    ).toBe(true)
    expect(
      tplAdoptVerify(tplOf(html), html, targetOf('<p><span><b>x</b><!--$-->v</span></p>')),
    ).toBe(false)
  })

  it('adopts a row where the SAME element carries two slots', () => {
    const html = '<p> <b>x</b> </p>'
    expect(
      tplAdoptVerify(
        tplOf(html),
        html,
        targetOf('<p><!--$-->a<!--/$--><b>x</b><!--$-->z<!--/$--></p>'),
      ),
    ).toBe(true)
  })

  it('REFUSES when the SECOND of two slots is malformed', () => {
    // A verify that stopped at the first good range would adopt this.
    const html = '<p> <b>x</b> </p>'
    expect(
      tplAdoptVerify(tplOf(html), html, targetOf('<p><!--$-->a<!--/$--><b>x</b><!--$-->z</p>')),
    ).toBe(false)
  })
})

describe('a MOUNT-SLOT template matches a server range, or refuses', () => {
  // A `<!>` in the template is where a compiled `_mountSlot` will put a
  // subtree — a conditional child, a `.map()`, a nested list. SSR emits that
  // subtree wrapped in a `<!--$-->…<!--/$-->` range because its node count is
  // not knowable from the markup.

  const SLOT_END = '<p><b>x</b><!></p>'
  const SLOT_MID = '<p><!><b>x</b></p>'

  it('adopts a trailing slot whose server range is present', () => {
    // The control.
    expect(
      tplAdoptVerify(
        tplOf(SLOT_END),
        SLOT_END,
        targetOf('<p><b>x</b><!--$--><i>v</i><!--/$--></p>'),
      ),
    ).toBe(true)
  })

  it('REFUSES a trailing slot with NO server range', () => {
    // The template says a subtree belongs here and the server rendered none.
    // Adopting would let the compiled bind resolve its placeholder to a real
    // SSR node, and `_mountSlot` would then delete that node — silently
    // removing content the server did render.
    expect(tplAdoptVerify(tplOf(SLOT_END), SLOT_END, targetOf('<p><b>x</b></p>'))).toBe(false)
  })

  it('adopts a MID slot whose range is present', () => {
    // A slot with static siblings after it, which is the case where server and
    // clone child indices disagree until the range collapses.
    expect(
      tplAdoptVerify(
        tplOf(SLOT_MID),
        SLOT_MID,
        targetOf('<p><!--$--><i>v</i><!--/$--><b>x</b></p>'),
      ),
    ).toBe(true)
  })

  it('REFUSES a mid slot with no range', () => {
    expect(tplAdoptVerify(tplOf(SLOT_MID), SLOT_MID, targetOf('<p><b>x</b></p>'))).toBe(false)
  })

  it('REFUSES a mid slot whose range sits at the WRONG index', () => {
    // The template puts it first; the server put it last. Every child index
    // after the divergence is off, so the static refs land on the wrong nodes.
    expect(
      tplAdoptVerify(
        tplOf(SLOT_MID),
        SLOT_MID,
        targetOf('<p><b>x</b><!--$--><i>v</i><!--/$--></p>'),
      ),
    ).toBe(false)
  })

  it('adopts an EMPTY range for a slot whose value rendered nothing', () => {
    expect(
      tplAdoptVerify(tplOf(SLOT_END), SLOT_END, targetOf('<p><b>x</b><!--$--><!--/$--></p>')),
    ).toBe(true)
  })

  it('adopts a range holding SEVERAL nodes', () => {
    // A `.map()` renders N; the range is what makes N knowable.
    expect(
      tplAdoptVerify(
        tplOf(SLOT_END),
        SLOT_END,
        targetOf('<p><b>x</b><!--$--><i>1</i><i>2</i><i>3</i><!--/$--></p>'),
      ),
    ).toBe(true)
  })

  it('adopts NESTED ranges inside a slot', () => {
    // Accessor ranges nest, so the close-marker scan is depth-aware. Matching
    // the first `/$` would end the outer range early and hand the rest of the
    // element to the wrong owner.
    expect(
      tplAdoptVerify(
        tplOf(SLOT_END),
        SLOT_END,
        targetOf('<p><b>x</b><!--$--><i><!--$-->in<!--/$--></i><!--/$--></p>'),
      ),
    ).toBe(true)
  })

  it('REFUSES a slot range whose close marker never arrives', () => {
    expect(
      tplAdoptVerify(tplOf(SLOT_END), SLOT_END, targetOf('<p><b>x</b><!--$--><i>v</i></p>')),
    ).toBe(false)
  })
})

describe('a bind-managed element has its stray server texts removed', () => {
  // A template element the compiler emits EMPTY is one whose content the bind
  // owns (`_setChild`). SSR filled it, so the verify has to decide what to do
  // with what it finds.

  const EMPTY_EL = '<p></p>'

  const withTexts = (...parts: string[]): Element => {
    const host = document.createElement('div')
    host.innerHTML = '<p></p>'
    const el = host.firstElementChild!
    for (const t of parts) el.appendChild(document.createTextNode(t))

    return el
  }

  it('KEEPS a sole bare text — the bind rewrites it in place', () => {
    // `_setChild`\'s sole-text fast path writes `.data` on the existing node,
    // and the value matches by construction, so the write is free. Removing it
    // would throw away a node the bind is about to recreate.
    const el = withTexts('server')
    expect(tplAdoptVerify(tplOf(EMPTY_EL), EMPTY_EL, el)).toBe(true)
    expect(el.childNodes.length, 'the node is reused').toBe(1)
  })

  it('REMOVES several bare texts — the fast path cannot reuse them', () => {
    // A parser-merge shape the sole-text path has no answer for. Leaving them
    // means the bind writes into one and the others stay on the page.
    const el = withTexts('a', 'b')
    expect(tplAdoptVerify(tplOf(EMPTY_EL), EMPTY_EL, el)).toBe(true)
    expect(el.childNodes.length, 'cleared before the bind runs').toBe(0)
  })

  it('adopts an element the server left genuinely empty', () => {
    expect(tplAdoptVerify(tplOf(EMPTY_EL), EMPTY_EL, targetOf('<p></p>'))).toBe(true)
  })

  it('PARKS server ELEMENTS in a bind-managed slot for `_setChild` to claim (#4599)', () => {
    // A structural `_setChild` value (a VNode, an array, a fused mix) renders
    // as elements, marker-less. The verify leaves the DOM as it is and marks
    // the ELEMENT with its first server child; `_setChild` claims it by
    // identity, and a build whose bind never claims it empties it
    // (`setchild-empty-element-adoption`).
    const el = targetOf('<p><b>x</b></p>')
    const b = el.firstChild
    const prev = _beginParkBatch()
    expect(tplAdoptVerify(tplOf(EMPTY_EL), EMPTY_EL, el)).toBe(true)
    expect(_endParkBatch(prev)).toEqual([el])
    expect(_takeParked(el)).toBe(b)
    expect([...el.childNodes]).toEqual([b])
  })
})

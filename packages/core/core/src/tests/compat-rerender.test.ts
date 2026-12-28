/**
 * When a component of a compat layer renders again, and what its element refs
 * may ask for (#5447). The layers' own tests drive it through their entry
 * functions; these pin the rule on its own.
 */
import { createRerender, elementRef, inElementRef } from '../compat'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const el = { nodeName: 'P' } as Element
const other = { nodeName: 'Q' } as Element

/** An instance whose render calls refs, as rebuilding its elements does. */
function component(render: (n: number) => void) {
  const instance = { unmounted: false, renders: 0, rerender: () => {} }
  instance.rerender = createRerender(instance, component, () => {
    if (++instance.renders > 20) throw new Error('rendered without end')
    render(instance.renders)
  })

  return instance
}

/** What replacing the element of `ref` calls. */
const replace = (ref: (value: Element | null) => unknown) => {
  ref(null)
  ref(el)
}

describe('createRerender', () => {
  it('renders once, in a microtask, however often it is asked', async () => {
    const c = component(() => {})
    c.rerender()
    c.rerender()
    expect(c.renders).toBe(0)
    await tick()
    expect(c.renders).toBe(1)

    c.rerender()
    await tick()
    expect(c.renders).toBe(2)
  })

  it('renders nothing after the instance was removed', async () => {
    const c = component(() => {})
    c.rerender()
    c.unmounted = true
    await tick()
    c.rerender()
    await tick()
    expect(c.renders).toBe(0)
  })

  it('renders again when a write during a render asks for it', async () => {
    const c = component((n) => {
      if (n === 1) c.rerender()
    })
    c.rerender()
    await tick()
    expect(c.renders).toBe(2)
  })

  it('renders once for a ref that got its first element, and stops there', async () => {
    const ref = elementRef(() => {}, () => c.rerender())
    const c = component(() => replace(ref))
    ref(el)
    await tick()
    expect(c.renders).toBe(1)
  })

  it('stops for a ref written inline, which is a new function in every render', async () => {
    const inline = () => elementRef(() => {}, () => c.rerender())
    let last = inline()
    const c = component(() => {
      last(null)
      last = inline()
      last(el)
    })
    last(el)
    await tick()
    expect(c.renders).toBe(1)

    // An update from elsewhere renders, and once more for the new function.
    c.rerender()
    await tick()
    expect(c.renders).toBe(3)
  })

  it('renders for an element that appears or goes', async () => {
    const own = elementRef(() => {}, () => c.rerender())
    const extra = elementRef(() => {}, () => c.rerender())
    const c = component((n) => {
      replace(own)
      if (n === 1) extra(el)
      else if (n === 3) extra(null)
      else if (n < 3) replace(extra)
    })
    own(el)
    await tick()
    // 1: `extra` appears. 2: both are replaced.
    expect(c.renders).toBe(2)

    c.rerender()
    await tick()
    // 3: `extra` goes. 4: only `own` is replaced.
    expect(c.renders).toBe(4)
  })

  it('renders for a second ref that takes the place of the first', async () => {
    const a = elementRef(() => {}, () => c.rerender())
    const b = elementRef(() => {}, () => c.rerender())
    const c = component((n) => {
      if (n === 1) {
        a(null)
        b(el)
      } else replace(b)
    })
    c.rerender()
    await tick()
    expect(c.renders).toBe(2)
  })

  it('renders for another element, also when only a ref asked for the render', async () => {
    const asks = () => elementRef(() => {}, () => c.rerender())
    const a = asks()
    const b = asks()
    const c = component((n) => {
      if (n === 1) {
        a(null)
        b(other)
      } else {
        b(null)
        b(other)
      }
    })
    a(el)
    await tick()
    expect(c.renders).toBe(2)
  })

  it('runs its renders where the layer wants them', () => {
    const jobs: (() => void)[] = []
    let renders = 0
    const rerender = createRerender(
      { unmounted: false },
      component,
      () => renders++,
      (job) => jobs.push(job),
    )
    rerender()
    rerender()
    expect(renders).toBe(0)
    expect(jobs).toHaveLength(1)
    jobs[0]!()
    expect(renders).toBe(1)
  })

  it('renders an instance that was made by the render in progress', async () => {
    let child: ReturnType<typeof component> | undefined
    const parent = component(() => {
      const made = component(() => replace(ref))
      const ref = elementRef(() => {}, () => made.rerender())
      ref(el)
      child = made
    })
    parent.rerender()
    await tick()
    expect(parent.renders).toBe(1)
    expect(child?.renders).toBe(1)
  })

  it('keeps an earlier reason to render when a ref asks as well', async () => {
    const a = elementRef(() => {}, () => c.rerender())
    const b = elementRef(() => {}, () => c.rerender())
    const c = component((n) => {
      if (n === 1) {
        a(null)
        b(el)
      }
    })
    c.rerender()
    a(el)
    await tick()
    // Had the ref won, `a` for `b` would look like a replaced element.
    expect(c.renders).toBe(2)
  })
})

describe('elementRef', () => {
  it('says that a ref is being called, also after one that throws', () => {
    const seen: boolean[] = []
    const ref = elementRef(() => {}, () => {
      seen.push(inElementRef())
      throw new Error('from the ref')
    })
    expect(() => ref(el)).toThrow('from the ref')
    seen.push(inElementRef())
    expect(seen).toEqual([true, false])
  })
})

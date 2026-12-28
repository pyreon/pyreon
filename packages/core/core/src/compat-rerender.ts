import { _nextRun } from './compat-run'

/**
 * When a component of a compat layer renders again, and what its element refs
 * may ask for.
 *
 * Such a component renders again by making its elements again, so each of its
 * element refs loses its element and gets the new one. Vue, Solid and Svelte
 * keep the element, and their ref hears nothing. A ref that writes state
 * (`ref={setNode}`) has to get the new element here, but the write must not ask
 * for a render: that one replaces the element again, without end.
 *
 * So a write from an element ref asks for a render only when an element
 * appeared or went, which is when the original writes it as well.
 */

/** One render of a mounted component, up to its last element ref. */
interface Rebuild {
  /** Nothing but element refs asked for it. */
  byRef: boolean
  /** How many more elements each ref got than it lost: 0 when its element was replaced. */
  gained: Map<unknown, number>
  /** The renders that element refs asked for while it ran. */
  asked: { ref: ElementRef; request: () => void }[]
}

/** An element ref that is being called. */
interface ElementRef {
  /** What the component passed: a function, or an object that stands for it. */
  given: unknown
  /** The same for two functions of one source on elements of one name. */
  like: unknown
}

let rebuild: Rebuild | null = null
let active: ElementRef | null = null

/** Whether an element ref is being called, i.e. a write now comes from one. */
export function inElementRef(): boolean {
  return active !== null
}

/**
 * Wraps what the `ref` of an element calls. `given` is what the component
 * passed, by which the ref is known in the next render.
 */
export function elementRef<E extends Node>(
  given: unknown,
  call: (el: E | null) => unknown,
): (el: E | null) => void {
  let name = ''

  return (el) => {
    if (el !== null) name = el.nodeName
    // A function written in the body is a new one in every render
    const like = rebuild?.byRef && typeof given === 'function' ? name + given : given
    if (rebuild !== null) {
      const { gained } = rebuild
      for (const key of new Set([given, like])) gained.set(key, (gained.get(key) ?? 0) + (el ? 1 : -1))
    }
    const outer = active
    active = { given, like }
    try {
      call(el)
    } finally {
      active = outer
    }
  }
}

/**
 * The function that asks for a render of one instance of `component`. It calls
 * `render` once however often it is asked before that, and never after the
 * instance was removed. `later` runs a job at the end of the task.
 */
export function createRerender(
  instance: { unmounted: boolean },
  component: Function,
  render: () => void,
  later: (job: () => void) => void = queueMicrotask,
): () => void {
  // What the refs of an instance write is new to it while the render that made it runs
  const madeIn = rebuild
  let scheduled = false
  let byRef = false

  const schedule = (fromRef: boolean): void => {
    byRef = fromRef && (byRef || !scheduled)
    if (scheduled) return
    scheduled = true
    const next = _nextRun(instance, component)
    later(() => {
      scheduled = false
      if (!instance.unmounted) next(() => runRebuild(byRef, render))
    })
  }

  return () => {
    if (instance.unmounted) return
    // Decided when the render is done: the same ref may still get its element
    if (active !== null && rebuild !== null && rebuild !== madeIn) {
      rebuild.asked.push({ ref: active, request: () => schedule(true) })
    } else schedule(active !== null)
  }
}

function runRebuild(byRef: boolean, render: () => void): void {
  const outer = rebuild
  const outerRef = active
  const current: Rebuild = { byRef, gained: new Map(), asked: [] }
  rebuild = current
  active = null
  try {
    render()
  } finally {
    rebuild = outer
    active = outerRef
    for (const { ref, request } of current.asked) if (elementsChanged(current, ref)) request()
  }
}

/**
 * Whether `ref` was called because an element appeared or went, not because one
 * was replaced. A ref written in the body cannot be matched with the one before
 * it, so it asks for one more render. In that one, which only refs asked for,
 * refs that look alike count as the same.
 */
function elementsChanged({ byRef, gained }: Rebuild, { given, like }: ElementRef): boolean {
  return gained.get(given) !== 0 && (!byRef || gained.get(like) !== 0)
}

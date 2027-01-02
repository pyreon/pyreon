/** The same page on Vue itself and on this layer, with what both show and log. */
import type { ComponentFn } from '@pyreon/core'
import * as Vue from 'vue'
import * as Layer from '../../index'
import { createElement } from '../../jsx-runtime'

/** What a page is written with. Children go to a component as its default slot. */
export type Api = Pick<
  typeof Vue,
  | 'computed'
  | 'customRef'
  | 'defineComponent'
  | 'effectScope'
  | 'getCurrentInstance'
  | 'inject'
  | 'nextTick'
  | 'onBeforeMount'
  | 'onBeforeUnmount'
  | 'onBeforeUpdate'
  | 'onErrorCaptured'
  | 'onMounted'
  | 'onScopeDispose'
  | 'onUnmounted'
  | 'onUpdated'
  | 'provide'
  | 'reactive'
  | 'ref'
  | 'shallowReactive'
  | 'shallowRef'
  | 'toRefs'
  | 'watch'
  | 'watchEffect'
> & {
  h: (type: unknown, props?: Record<string, unknown> | null, children?: unknown[]) => Vue.VNode
  mount: (component: unknown, page: Element) => () => void
}

/** Vue shows a VNode in one place only. A slot may be shown in several. */
function copy(child: unknown): unknown {
  if (Array.isArray(child)) return child.map(copy)
  if (!Vue.isVNode(child)) return child
  const vnode = Vue.cloneVNode(child)
  if (Array.isArray(vnode.children)) vnode.children = copy(vnode.children) as Vue.VNodeArrayChildren

  return vnode
}

export const vue: Api = {
  ...Vue,
  h: (type, props, children) =>
    typeof type === 'string'
      ? Vue.h(type, props, children as Vue.VNodeArrayChildren)
      : Vue.h(type as Vue.Component, props ?? null, children && { default: () => copy(children) as Vue.VNodeArrayChildren }),
  mount: (component, page) => {
    const app = Vue.createApp(component as Vue.Component)
    app.config.warnHandler = () => {}
    app.mount(page)

    return () => app.unmount()
  },
}

export const layer: Api = {
  ...(Layer as unknown as Api),
  h: (type, props, children) =>
    createElement(type as string, props as Record<string, never>, ...((children ? [children] : []) as [])) as unknown as Vue.VNode,
  mount: (component, page) => Layer.createApp(component as ComponentFn).mount(page) as () => void,
}

/** One side: a page, and what happened on it. */
export class Side {
  readonly page = document.createElement('div')
  private log: string[] = []
  private readonly ids = new WeakMap<Node, number>()
  private count = 0

  constructor(
    readonly name: string,
    readonly api: Api,
  ) {}

  /** What the page shows. Each element has a number of its own, so that a new one in its place is seen. */
  shown(node: Node = this.page): string {
    const kids = (): string => [...node.childNodes].map((child) => this.shown(child)).join('')
    if (node === this.page) return kids()
    if (node.nodeType === 3) return (node as Text).data
    if (node.nodeType !== 1) return ''
    const el = node as Element
    if (!this.ids.has(el)) this.ids.set(el, this.count++)
    const attrs = [...el.attributes].map(({ name, value }) => ` ${name}=${value}`).sort()
    // Vue writes an attribute for it too, which says nothing in HTML. What counts is the option that is chosen.
    if (el.localName === 'select') attrs.splice(0, Infinity, ...attrs.filter((it) => !it.startsWith(' value=')), ` shows=${(el as HTMLSelectElement).value}`)

    return `<${el.localName}#${this.ids.get(el)}${attrs.join('')}>${kids()}</>`
  }

  readonly say = (what: string): void => {
    this.log.push(what)
  }

  /** What was said since the last call. */
  logged(): string[] {
    return this.log.splice(0)
  }

  /** Until nothing waits any more. */
  async settle(): Promise<void> {
    for (let turn = 0; turn < 3; turn++) await this.api.nextTick()
  }
}

/** What runs on both sides: the component to mount, and what is done to the page. */
export type Steps = [component: unknown, ...steps: (() => unknown)[]]

/** Lines in a row that Vue has, and what this layer has in their place. */
export interface Difference {
  why: string
  vue: string[]
  here: string[]
}

function asHere(lines: string[], { why, vue: theirs, here }: Difference): string[] {
  const at = lines.findIndex((_line, start) => theirs.every((line, i) => lines[start + i] === line))
  if (at < 0) throw new Error(`Vue does not do this: ${why}`)

  return [...lines.slice(0, at), ...here, ...lines.slice(at + theirs.length)]
}

/**
 * Run a page on Vue and on this layer. After each step both must agree on what
 * it shows, on which elements were kept, and on what was said, in its order.
 * What stays different is one of the `differences`, and those must be there.
 */
export async function compare(open: (side: Side) => Steps, differences: readonly Difference[] = []): Promise<void> {
  const told: string[][] = []
  for (const side of [new Side('Vue', vue), new Side('here', layer)]) {
    const steps: string[] = []
    const step = async (what: string, act: () => unknown): Promise<void> => {
      act()
      await side.settle()
      // An async component comes with a task of its own. And the clock has to go on: Vue ignores a click that bubbles to a
      // handler which came in the same millisecond, and a timer can end a little early.
      const now = Date.now()
      do await new Promise((resolve) => setTimeout(resolve))
      while (Date.now() === now)
      await side.settle()
      steps.push(`${what}: ${side.shown()}`, ...side.logged())
    }
    document.body.append(side.page)
    const [component, ...acts] = open(side)
    let stop!: () => void
    await step('mount', () => {
      stop = side.api.mount(component, side.page)
    })
    for (const [index, act] of acts.entries()) await step(`step ${index + 1}`, act)
    await step('unmount', stop)
    side.page.remove()
    told.push(steps)
  }
  expect(told[1]).toEqual(differences.reduce(asHere, told[0]!))
}

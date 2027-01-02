/**
 * Every prop of every primitive follows a value that changes: the page then looks like a page that was drawn with the new
 * value, after a mount and after hydration. The tables are typed by the props, so a new prop needs a sample.
 */
import { h, type ComponentFn, type VNode, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { follows, pageOf, summary, type Sample, type Samples } from '@pyreon/test-utils/follows'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as P from '../index'
import type { HtmlPassthroughProps } from '../types/shared'

const need = (first: unknown, second: unknown, rest: Partial<Sample> = {}): Sample => ({ values: [first, second], optional: false, ...rest })

/** A handler is not on the page, so the sample does what calls it. The two answer differently. */
let heard: string[] = []
const says = (name: string) => () => void heard.push(name)

const event = (act: (root: HTMLElement) => void, rest: Partial<Sample> = {}): Sample => ({
  values: [says('first'), says('second')],
  probe: (root) => {
    heard = []
    act(root)

    return heard.join()
  },
  ...rest,
})

const on = (selector: string, make: () => Event) => (root: HTMLElement) => void root.querySelector(selector)!.dispatchEvent(make())
const click = on('button, a, [role=button]', () => new MouseEvent('click', { bubbles: true, cancelable: true }))

const pointer = (type: string, x: number, y: number): Event =>
  Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1 })

const swipe = (x: number, y: number) => (root: HTMLElement) => {
  const el = root.querySelector('[role=button]')!
  el.dispatchEvent(pointer('pointerdown', 100, 100))
  el.dispatchEvent(pointer('pointerup', 100 + x, 100 + y))
}

const noop = (): void => {}

type Shared = Samples<Omit<HtmlPassthroughProps, `data-${string}` | `aria-${string}`>>

const shared = {
  id: ['one', 'two'],
  class: ['one', 'two'],
  style: ['opacity: 0.1', { opacity: '0.2', padding: '1px' }],
  accessibilityLabel: ['one', 'two'],
  accessibilityHidden: [true, false],
  accessibilityRole: ['button', 'image'],
  role: ['navigation', 'main'],
  translateX: [1, 2],
  translateY: [1, 2],
  scale: [1, 2],
  rotate: [1, 2],
  // Not in the type by name: any `data-*` and `aria-*`.
  'data-x': ['one', 'two'],
  'aria-label': ['one', 'two'],
  'aria-hidden': ['true', 'false'],
} satisfies Shared & Record<string, readonly [unknown, unknown]>

const base = {
  padding: ['xs', 'xl'],
  paddingX: ['xs', 'xl'],
  paddingY: ['xs', 'xl'],
  margin: ['xs', 'xl'],
  marginX: ['xs', 'xl'],
  marginY: ['xs', 'xl'],
  background: ['primary', 'danger'],
  radius: ['sm', 'lg'],
} as const

const box = { ...base, align: ['start', 'end'], justify: ['start', 'end'], gap: ['xs', 'xl'], wrap: [true, false] } as const
const disabled = [true, false] as const
const children = ['one', 'two'] as const

const playback = {
  // The type wants one, but a source can come later.
  src: ['one.mp4', 'https://e.com/two.mp4'],
  autoPlay: [true, false],
  loop: [true, false],
  muted: [true, false],
  onStatusChange: event(on('audio, video', () => new Event('pause'))),
} as const

const fixedRole = 'the element has a role of its own, which only `role` replaces'

interface Entry {
  readonly component: unknown
  readonly samples: Record<string, Sample | Sample['values'] | string>
  readonly props?: Record<string, unknown>
}

/** `Props` is the type of the component, so that `samples` has all of its names. */
const entry = <Props,>(component: (props: Props) => unknown, samples: Samples<Props>, props: Record<string, unknown> = {}): Entry => ({ component, samples: samples as Entry['samples'], props })

/** What decides an animation counts from the next one: `show` changes by itself, and the sample reads how it runs. */
const show = signal(true)

const next = (shown: boolean) => (from: unknown, to: unknown, rest: Partial<Sample> = {}): Sample => ({
  values: [from, to],
  probe: async (root) => {
    show.set(!shown)
    await settled()
    show.set(shown)
    await settled()
    const { transitionDuration, transitionTimingFunction, transform } = (root.firstElementChild as HTMLElement).style
    show.set(true)

    return [transitionDuration, transitionTimingFunction, transform].join()
  },
  ...rest,
})

const entering = next(true)
const leaving = next(false)
/** Longer than an animation without a duration takes. */
const ended = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80))
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))

/** A component that only means something inside another one. */
const inside = <Props,>(outer: (content: VNodeChild) => VNodeChild, component: (props: Props) => unknown) => (props: Props): unknown =>
  outer(h(component as ComponentFn, props as Record<string, unknown>))

const tabs = (value: string) => (content: VNodeChild): VNodeChild => h(P.Tabs, { value, onChange: noop }, content)
const canvas = (content: VNodeChild): VNodeChild => h(P.Canvas, { width: 90, height: 90 }, content)
const fill = ['primary', 'danger'] as const
const paint = { fill, stroke: fill, strokeWidth: { values: [2, 3], with: { stroke: 'primary' } } } as const

const TABLE: Record<string, Entry> = {
  Stack: entry(P.Stack, { ...shared, ...box, direction: ['row', 'column'], children }),
  Inline: entry(P.Inline, { ...shared, ...box, children }),
  Layer: entry(P.Layer, { ...shared, ...base, align: ['start', 'end'], children }),
  Scroll: entry(P.Scroll, { ...shared, ...base, axis: ['horizontal', 'vertical'], children }),
  Spacer: entry(P.Spacer, shared),
  Text: entry(P.Text, { ...shared, color: ['primary', 'danger'], size: ['xs', 'xl'], weight: ['regular', 'bold'], font: ['One', 'Two'], truncate: [true, false], children }),
  Heading: entry(P.Heading, { ...shared, level: [2, 3], color: ['primary', 'danger'], children }),
  Image: entry(P.Image, { ...shared, src: ['one.png', '/two.png'], alt: need('one', 'two'), fit: ['fill', 'contain'], width: [10, '50%'], height: [10, '50%'] }, { src: 'a.png', alt: 'a' }),
  Icon: entry(P.Icon, { ...shared, 'aria-hidden': ['false', 'true'], accessibilityHidden: 'an icon without a label is hidden anyway', name: need('one', 'two'), size: ['sm', 'lg'], color: ['primary', 'danger'] }, { name: 'a' }),
  Audio: entry(P.Audio, { ...shared, ...playback, volume: { values: [0.2, 3], probe: (root) => root.querySelector('audio')!.volume } }, { src: 'a.mp3' }),
  Video: entry(P.Video, { ...shared, ...playback, controls: [false, true], width: [10, '50%'], height: [10, '50%'] }, { src: 'a.mp4' }),
  Button: entry(P.Button, { ...shared, disabled, variant: ['secondary', 'danger'], onPress: event(click, { optional: false }), children }, { onPress: noop }),
  Press: entry(
    P.Press,
    {
      ...shared,
      accessibilityRole: fixedRole,
      disabled,
      onPress: event(click, { optional: false }),
      onLongPress: 'it needs half a second: see the test of its own',
      onSwipeLeft: event(swipe(-60, 0)),
      onSwipeRight: event(swipe(60, 0)),
      onSwipeUp: event(swipe(0, -60)),
      onSwipeDown: event(swipe(0, 60)),
      children,
    },
    { onPress: noop },
  ),
  Link: entry(P.Link, { ...shared, to: need('/one', '/two'), external: [true, false], children }, { to: '/' }),
  Field: entry(
    P.Field as (props: P.FieldProps & { multiline?: boolean; onSubmit?: () => void }) => unknown,
    {
      ...shared,
      value: need('one', 'two'),
      kind: ['email', 'password'],
      placeholder: ['one', 'two'],
      disabled,
      multiline: [true, false],
      onChangeText: event(on('input', () => new Event('input', { bubbles: true })), { optional: false }),
      onSubmit: event(on('input', () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))),
      ...{
        lines: { values: [2, 4], with: { multiline: true } },
        min: { values: ['2026-01-01', '2026-02-01'], with: { kind: 'date' } },
        max: { values: ['2026-01-01', '2026-02-01'], with: { kind: 'date' } },
      },
    } as never,
    { value: '', onChangeText: noop },
  ),
  Toggle: entry(P.Toggle, { ...shared, accessibilityRole: fixedRole, value: need(true, false), disabled, onChange: event(on('input', () => new Event('change', { bubbles: true })), { optional: false }) }, { value: false, onChange: noop }),
  Select: entry(
    P.Select,
    {
      ...shared,
      value: 'happy-dom shows the first option of a list that comes in as a whole: see live-props.browser.test.tsx',
      options: need([{ value: 'a', label: 'A' }], [{ value: 'b', label: 'B' }]),
      placeholder: ['one', 'two'],
      disabled,
      onChange: event(on('select', () => new Event('change', { bubbles: true })), { optional: false }),
    },
    { value: 'a', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], onChange: noop },
  ),
  Modal: entry(P.Modal, { ...shared, open: need(true, false), onClose: event(on('dialog', () => new Event('cancel')), { optional: false }), children }, { open: false, onClose: noop }),
  Split: entry(P.Split, { ...shared, showDetail: need(true, false), sidebar: need('one', 'two'), backLabel: ['one', 'two'], onBack: event(click, { optional: false }), children }, { showDetail: false, sidebar: 'side', onBack: noop }),
  Tabs: entry(
    P.Tabs as (props: Omit<P.TabsProps, 'router'>) => unknown,
    { ...shared, value: 'a panel that was shown stays mounted: see navigation.test.tsx', onChange: event(on('[role=tab]:last-child', () => new MouseEvent('click', { bubbles: true })), { optional: false }), children: 'see <Tab>, and navigation.test.tsx' },
    { value: 'a', onChange: noop, children: ['a', 'b'].map((value) => h(P.Tab, { value, label: value }, value)) },
  ),
  Tab: entry(
    inside(tabs('a'), P.Tab),
    { value: 'it names the tab: another value is another tab', label: need('one', 'two'), icon: ['one', 'two'], 'data-testid': ['one', 'two'], children },
    { value: 'a', label: 'a' },
  ),
  CanvasRect: entry(inside(canvas, P.CanvasRect), { x: need(1, 2), y: need(1, 2), width: need(1, 2), height: need(1, 2), radius: [1, 2], ...paint }, { x: 0, y: 0, width: 5, height: 5 }),
  CanvasCircle: entry(inside(canvas, P.CanvasCircle), { cx: need(1, 2), cy: need(1, 2), r: need(1, 2), ...paint }, { cx: 0, cy: 0, r: 5 }),
  CanvasPath: entry(inside(canvas, P.CanvasPath), { d: need('M0 0', 'M1 1'), ...paint }, { d: 'M0 0L9 9' }),
  CanvasLine: entry(inside(canvas, P.CanvasLine), { x1: need(1, 2), y1: need(1, 2), x2: need(1, 2), y2: need(1, 2), stroke: fill, strokeWidth: [2, 3] }, { x1: 0, y1: 0, x2: 5, y2: 5 }),
  CanvasText: entry(inside(canvas, P.CanvasText), { x: need(1, 2), y: need(1, 2), size: [10, 20], fill, children }, { x: 0, y: 0 }),
  Web: entry(P.Web, { children }),
  Gesture: entry(P.Gesture, { ...shared, onPan: 'read at each event: see gesture.test.tsx', onPinch: 'read at each event', onRotate: 'read at each event', children }),
  Transition: entry(
    P.Transition,
    {
      ...shared,
      show: need(true, false, { with: { duration: 0 }, probe: ended }),
      name: leaving('scale', 'slide-up'),
      duration: entering(100, 200),
      easing: entering('linear', 'ease-in'),
      bounce: entering(0.1, 0.5, { with: { easing: 'spring' } }),
      enterDuration: entering(100, 200),
      enterEasing: entering('linear', 'ease-in'),
      leaveDuration: leaving(100, 200),
      leaveEasing: leaving('linear', 'ease-in'),
      children,
    },
    { show: () => show() },
  ),
  TransitionGroup: entry(P.TransitionGroup, { ...shared, children }),
  Canvas: entry(P.Canvas, { ...shared, width: need(10, 20), height: need(10, 20), background: ['primary', 'danger'], children: 'the shapes have entries of their own' }, { width: 5, height: 5 }),
  WebView: entry(
    P.WebView as (props: Pick<P.WebViewProps, 'html' | 'src' | 'grow'>) => unknown,
    { id: ['one', 'two'], class: ['one', 'two'], 'aria-label': ['one', 'two'], html: ['<p>one</p>', '<p>two</p>'], src: ['/one', '/two'], grow: [true, false] } as never,
  ),
}

beforeAll(() => {
  // happy-dom has no modal dialogs of its own in every version.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => {
  show.set(true)
  document.body.replaceChildren()
})

describe('a long press', () => {
  const held = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 520))

  it('calls the handler of now, and none while it is disabled or after it is gone', async () => {
    const onLongPress = signal<unknown>(undefined)
    const disabled = signal(true)
    const props = Object.defineProperties({}, { onLongPress: { get: onLongPress, enumerable: true }, disabled: { get: disabled, enumerable: true } })
    const root = document.body.appendChild(document.createElement('div'))
    const end = mount(h(P.Press as unknown as ComponentFn, Object.defineProperty(props, 'onPress', { value: noop, enumerable: true })), root)
    /** What is called during a long press, with `meanwhile` right after its start. */
    const hold = async (meanwhile: () => void = noop): Promise<string> => {
      heard = []
      root.firstElementChild!.dispatchEvent(pointer('pointerdown', 1, 1))
      meanwhile()
      await held()

      return heard.join()
    }
    onLongPress.set(says('late'))
    expect(await hold()).toBe('')
    disabled.set(false)
    expect(await hold()).toBe('late')
    expect(await hold(() => disabled.set(true))).toBe('')
    disabled.set(false)
    expect(await hold(end)).toBe('')
  })
})

describe('after a mount', () => {
  it.each(Object.keys(TABLE))('%s', async (name) => {
    const { component, samples, props = {} } = TABLE[name]!
    expect(summary(await follows(component, samples as never, { props }))).toEqual([])
  })
})

/** The element of a primitive with these props, before it is mounted. */
const drawn = (component: unknown, props: Record<string, unknown>, live: Record<string, unknown> = {}): VNode => {
  const getters = Object.entries(live).map(([name, value]) => [name, { get: () => value, enumerable: true }])

  return (component as (props: object) => VNode)(Object.defineProperties({ ...props }, Object.fromEntries(getters)))
}

describe('a prop that can change', () => {
  /** What the element follows. Handlers are functions anyway. */
  const followed = (vnode: VNode): string[] =>
    Object.entries(vnode.props)
      .filter(([name, value]) => typeof value === 'function' && !/^(on[A-Z]|ref$)/.test(name))
      .map(([name]) => name)
      .sort()

  // The style follows every prop but the children.
  it.each<[string, unknown, Record<string, unknown>, Record<string, unknown>, string[]]>([
    // `value` of a field may be an accessor itself, so it always is one.
    ['Field value', P.Field, { onChangeText: noop, placeholder: 'p' }, { value: 'a' }, ['style', 'value']],
    ['Field kind', P.Field, { value: 'a', onChangeText: noop }, { kind: 'date' }, ['max', 'min', 'style', 'type', 'value']],
    ['Field min', P.Field, { value: 'a', onChangeText: noop, kind: 'date' }, { min: '2026-01-01' }, ['min', 'style', 'value']],
    ['Toggle value', P.Toggle, { onChange: noop }, { value: true }, ['checked', 'style']],
    ['Link to', P.Link, {}, { to: '/a' }, ['href', 'style']],
    ['Link external', P.Link, { to: '/a' }, { external: true }, ['rel', 'style', 'target']],
    ['Image src', P.Image, { alt: 'a' }, { src: 'a.png' }, ['src', 'style']],
    ['Button onPress', P.Button, {}, { onPress: noop }, ['style']],
    ['Button disabled', P.Button, { onPress: noop }, { disabled: true }, ['disabled', 'style']],
    ['Press onPress', P.Press, {}, { onPress: noop }, ['style']],
    ['Text color', P.Text, { id: 'a', 'data-x': 'b' }, { color: 'primary' }, ['style']],
    ['Text aria-label', P.Text, { id: 'a' }, { 'aria-label': 'b' }, ['aria-label', 'style']],
    ['Icon name', P.Icon, {}, { name: 'a' }, ['style']],
    ['Stack children', P.Stack, { gap: 'md' }, { children: 'a' }, []],
  ])('%s: only the attributes made of it follow it', (_name, component, props, live, names) => {
    expect(followed(drawn(component, props, live))).toEqual(names)
  })
})

it('a <Button> asks `disabled` at the press', () => {
  const disabled = signal(true)
  const props = Object.defineProperty({ onPress: says('pressed') }, 'disabled', { get: disabled, enumerable: true })
  const press = (P.Button(props as unknown as P.ButtonProps) as VNode).props.onClick as () => void
  heard = []
  press()
  expect(heard).toEqual([])
  disabled.set(false)
  press()
  expect(heard).toEqual(['pressed'])
})

describe('a value that is not there', () => {
  const page = (component: unknown, props: Record<string, unknown>, prop: string, value: () => unknown): HTMLElement => {
    const root = document.body.appendChild(document.createElement('div'))
    mount(h(component as ComponentFn, Object.defineProperty({ ...props }, prop, { get: value, enumerable: true })), root)

    return root.firstElementChild as HTMLElement
  }

  it.each<[string, unknown]>([
    ['Image', P.Image],
    ['Video', P.Video],
    ['Audio', P.Audio],
  ])('<%s> has no `src` until there is one', (_name, component) => {
    const src = signal<string | undefined>(undefined)
    const element = page(component, { alt: 'a' }, 'src', src)
    expect(element.hasAttribute('src')).toBe(false)
    src.set('a.mp4')
    expect(element.getAttribute('src')).toBe('/assets/a.mp4')
    src.set('')
    expect(element.hasAttribute('src')).toBe(false)
  })

  it('a `style` of null is no style', () => {
    const style = signal<unknown>(null)
    const element = page(P.Text, { color: 'primary' }, 'style', style)
    const own = element.style.cssText
    style.set({ opacity: '0.5' })
    expect(element.style.opacity).toBe('0.5')
    style.set(null)
    expect(element.style.cssText).toBe(own)
  })
})

describe('the buttons of <Tabs>', () => {
  const html = (tab: VNodeChild): Promise<string> => renderToString(h(P.Tabs as unknown as ComponentFn, { value: 'a', onChange: noop }, tab))
  const tab = (props: Record<string, unknown> = {}): VNode => h(P.Tab, { value: 'a', label: 'A', ...props } as never, 'panel')

  it('a tab with fixed props is written as it is', async () => {
    expect(await html(tab({ 'data-testid': 't' }))).toMatch(/<button[^>]* data-testid="t"[^>]*><span>A<\/span><\/button>/)
  })

  it('one that comes out of an accessor can become another one', async () => {
    const label = signal('A')
    const root = document.body.appendChild(document.createElement('div'))
    mount(h(P.Tabs as unknown as ComponentFn, { value: 'a', onChange: noop }, () => tab({ label: label(), icon: label() })), root)
    const button = root.querySelector('[role=tab]')!
    label.set('B')
    await settled()
    expect(root.querySelector('[role=tab]')).toBe(button)
    expect(button.textContent).toBe('B')
    expect(button.querySelector('use')!.getAttribute('href')).toBe('#B')
  })
})

/** A page from the server whose prop changes after it woke up, and a new page with the value of then. */
async function hydrated({ component, props }: Entry, prop: string, { values, with: needed }: Sample): Promise<{ page: string; fresh: string; keepsElement: boolean }> {
  const value = signal(values[0])
  const page = (): VNode => {
    const live = Object.defineProperty({ ...props, ...needed }, prop, { get: value, enumerable: true, configurable: true })

    return h(component as ComponentFn, live) as VNode
  }
  const root = document.body.appendChild(document.createElement('div'))
  root.innerHTML = await renderToString(page())
  const element = root.firstElementChild
  const stop = hydrateRoot(root, page())
  value.set(values[1])
  await settled()
  const now = pageOf(root)
  const keepsElement = root.firstElementChild === element
  stop()
  root.replaceChildren()
  const end = mount(page(), root)
  await settled()
  const fresh = pageOf(root)
  end()
  root.remove()

  return { page: now, fresh, keepsElement }
}

/** The props that choose the element. */
const REDRAWS = new Set(['level', 'multiline'])

describe('after hydration', () => {
  it.each(Object.keys(TABLE))('%s', async (name) => {
    const entry = TABLE[name]!
    const wrong: string[] = []
    for (const [prop, given] of Object.entries(entry.samples)) {
      if (typeof given === 'string') continue
      const sample = (Array.isArray(given) ? { values: given } : given) as Sample
      if (sample.probe) continue
      const { page, fresh, keepsElement } = await hydrated(entry, prop, sample)
      if (page !== fresh) wrong.push(prop)
      if (keepsElement === REDRAWS.has(prop)) wrong.push(`${prop}: its element`)
    }
    expect(wrong).toEqual([])
  })
})

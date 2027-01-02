// The attributes of a primitive on iOS and Android.
//
// The native emitters read the attributes they know and never see the others, so a name they do not know would leave the app
// without a word. `ATTRIBUTES` holds every attribute of every primitive. Its type takes the names from the web components: a
// new one does not type-check until it is here. `lowerAttributes` gives the web spellings (`aria-label`, `aria-hidden`,
// `role`) their native names and names whatever has no native form.

import { accessorBody, type AttrIR, bindingOf, type JsxElementIR, type JsxElementRewrite, type JsxRewriteContext } from '@pyreon/native-compiler/plugin-api'
import type * as Web from '../index'
import type { HtmlPassthroughProps } from '../types/shared'

/** The components of the package that draw something. The platform branches hold children and nothing else. */
type Primitive = {
  [K in keyof typeof Web]: K extends Capitalize<K> ? ((typeof Web)[K] extends (props: never) => unknown ? K : never) : never
}[keyof typeof Web]

type Drawn = Exclude<Primitive, 'Web' | 'NativeIOS' | 'NativeAndroid'>

type KeyOf<P> = P extends unknown ? keyof P : never
/** The attribute names a component spells out: neither `data-*` and `aria-*` nor its children. */
type Named<P> = Exclude<KeyOf<P>, `data-${string}` | `aria-${string}` | 'children' | symbol | number>
type Shared = Named<HtmlPassthroughProps>
type Own<K extends Drawn> = Exclude<Named<Parameters<(typeof Web)[K]>[0]>, Shared>

/**
 * `value`: any value. `literal`: read when the app is built, so it has to be written out in the source. `missing`: iOS and
 * Android do not have it yet. `web`: for the page alone, as `data-*` is, and nothing is said about it.
 */
type Reading = 'value' | 'literal' | 'missing' | 'web'

const LAYOUT = { background: 'value', margin: 'value', marginX: 'value', marginY: 'value', padding: 'value', paddingX: 'value', paddingY: 'value', radius: 'value' } as const
const PAINT = { fill: 'value', stroke: 'value', strokeWidth: 'value' } as const

export const ATTRIBUTES = {
  Audio: { autoPlay: 'value', loop: 'value', muted: 'value', onStatusChange: 'value', src: 'value', volume: 'value' },
  Button: { disabled: 'value', onPress: 'value', variant: 'value' },
  Canvas: { background: 'value', height: 'value', width: 'value' },
  CanvasCircle: { ...PAINT, cx: 'value', cy: 'value', r: 'value' },
  CanvasLine: { stroke: 'value', strokeWidth: 'value', x1: 'value', x2: 'value', y1: 'value', y2: 'value' },
  CanvasPath: { ...PAINT, d: 'value' },
  CanvasRect: { ...PAINT, height: 'value', radius: 'value', width: 'value', x: 'value', y: 'value' },
  CanvasText: { fill: 'value', size: 'value', x: 'value', y: 'value' },
  Field: { disabled: 'value', kind: 'value', lines: 'value', max: 'value', min: 'value', multiline: 'value', onChangeText: 'value', onSubmit: 'value', placeholder: 'value', value: 'value' },
  Gesture: { onPan: 'value', onPinch: 'value', onRotate: 'value' },
  Heading: { color: 'value', level: 'value' },
  Icon: { color: 'value', name: 'value', size: 'value' },
  Image: { alt: 'value', fit: 'value', height: 'value', src: 'value', width: 'value' },
  Inline: { ...LAYOUT, align: 'value', gap: 'value', justify: 'value', wrap: 'value' },
  Layer: { ...LAYOUT, align: 'value' },
  Link: { external: 'value', to: 'value' },
  Modal: { onClose: 'value', open: 'value' },
  Press: { disabled: 'value', onLongPress: 'value', onPress: 'value', onSwipeDown: 'value', onSwipeLeft: 'value', onSwipeRight: 'value', onSwipeUp: 'value' },
  Scroll: { ...LAYOUT, axis: 'literal' },
  Select: { disabled: 'value', onChange: 'value', options: 'value', placeholder: 'value', value: 'value' },
  Spacer: {},
  Split: { backLabel: 'missing', onBack: 'value', showDetail: 'value', sidebar: 'value' },
  Stack: { ...LAYOUT, align: 'value', direction: 'literal', gap: 'value', justify: 'value', wrap: 'value' },
  Tab: { icon: 'value', label: 'value', value: 'value' },
  Tabs: { onChange: 'value', router: 'value', value: 'value' },
  Text: { color: 'value', font: 'literal', size: 'value', truncate: 'value', weight: 'value' },
  Toggle: { disabled: 'value', onChange: 'value', value: 'value' },
  Transition: { bounce: 'value', duration: 'value', easing: 'literal', enterDuration: 'value', enterEasing: 'literal', leaveDuration: 'value', leaveEasing: 'literal', name: 'literal', show: 'value' },
  TransitionGroup: {},
  Video: { autoPlay: 'value', controls: 'value', height: 'value', loop: 'value', muted: 'value', onStatusChange: 'value', src: 'value', width: 'value' },
  WebView: {
    backNavigation: 'value', data: 'value', domStorage: 'value', grow: 'value', html: 'value', onDownload: 'value', onDownloadError: 'value', onError: 'value',
    onLoad: 'value', onMessage: 'value', reloadKey: 'value', saveDownloads: 'value', src: 'value',
  },
} as const satisfies { readonly [K in Drawn]: Readonly<Record<Own<K>, Reading>> }

/** What every primitive takes besides its own; the shapes of a canvas and a tab take none of them. */
const SHARED = {
  accessibilityHidden: 'value',
  accessibilityLabel: 'value',
  accessibilityRole: 'value',
  class: 'web',
  id: 'web',
  role: 'value',
  rotate: 'value',
  scale: 'value',
  style: 'value',
  translateX: 'value',
  translateY: 'value',
} as const satisfies Readonly<Record<Shared, Reading>>

const WITHOUT_SHARED: ReadonlySet<string> = new Set<Drawn>(['CanvasCircle', 'CanvasLine', 'CanvasPath', 'CanvasRect', 'CanvasText', 'Tab'])

/** They do not read the layout attributes at all. A canvas shape and a tab have nothing around them, a modal is not in the page. */
const WITHOUT_LAYOUT: ReadonlySet<string> = new Set([...WITHOUT_SHARED, 'Link', 'Modal', 'TransitionGroup'])

/** An event that iOS and Android read under a second name, on an element without the first. */
const SECOND_NAMES: { readonly [K in Drawn]?: Readonly<Record<string, string>> } = {
  Button: { onClick: 'onPress' },
  Field: { onChange: 'onChangeText' },
  Press: { onClick: 'onPress' },
}

/**
 * Whether iOS and Android read an attribute that the types do not have. It arrives, so there is nothing to say about it: the
 * layout ones work on nearly every primitive, a few events have a second name, and `direction` turns an `Inline`.
 */
function arrivesUntyped(primitive: Drawn, name: string, el: JsxElementIR): boolean {
  if (name in LAYOUT) return !WITHOUT_LAYOUT.has(primitive)
  const first = SECOND_NAMES[primitive]?.[name]
  if (first !== undefined) return !el.attrs.some((attr) => attr.kind === 'event' && `on${attr.name}` === first.toLowerCase())

  return primitive === 'Inline' && name === 'direction'
}

// ---------------------------------------------------------------------------------------------------------------------
// what to write instead
// ---------------------------------------------------------------------------------------------------------------------

/** What the web, or another library, calls an attribute that is here under another name. */
const CALLED_HERE: Readonly<Record<string, string>> = { checked: 'value', direction: 'axis', href: 'to', onChange: 'onChangeText', onClick: 'onPress', onInput: 'onChangeText' }

const ADVICE: Readonly<Record<string, string>> = {
  'aria-labelledby': 'Write the text into `aria-label`.',
  className: 'The web reads `class`.',
  hidden: 'Put the element into `<Show when={…}>`.',
  onClick: 'Put the element into `<Press onPress={…}>`.',
  onPress: 'Put the element into `<Press onPress={…}>`.',
  title: 'For a name that a screen reader reads, write `aria-label`.',
}

/** How many letters to add, to drop or to change to get from `a` to `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (letter === b[j - 1] ? 0 : 1)))
    row = next
  }

  return row[b.length]!
}

/** The attribute that `name` is a letter or two away from. */
function nearest(name: string, known: readonly string[]): string | undefined {
  const near = known.map((k) => ({ k, away: distance(name.toLowerCase(), k.toLowerCase()) })).filter(({ k, away }) => away <= Math.min(2, Math.floor(k.length / 3)))

  return near.sort((a, b) => a.away - b.away)[0]?.k
}

/** The end of a message about `name`: what to write instead, when there is something. */
function instead(primitive: Drawn, name: string, known: readonly string[]): string {
  if (primitive === 'Modal' && name in LAYOUT) return ' Write it on a `<Stack>` inside.'
  const here = CALLED_HERE[name]
  if (here !== undefined && known.includes(here)) return ` Write \`${here}\`.`
  const near = nearest(name, known)
  const advice = ADVICE[name] ?? (near === undefined ? undefined : `Did you mean \`${near}\`?`)

  return advice === undefined ? '' : ` ${advice}`
}

// ---------------------------------------------------------------------------------------------------------------------
// the lowering
// ---------------------------------------------------------------------------------------------------------------------

type Attribute = Exclude<AttrIR, { kind: 'spread' }>

/** The web's spellings of what every primitive takes. */
const WEB_NAMES: Readonly<Record<string, Shared>> = { 'aria-hidden': 'accessibilityHidden', 'aria-label': 'accessibilityLabel', role: 'accessibilityRole' }

/** The ARIA roles that iOS and Android have. */
const ROLES: ReadonlySet<string> = new Set(['button', 'heading', 'image', 'img'])

/** The roles written in `value`, also in a choice, that iOS and Android do not have. */
function foreignRoles(value: Extract<AttrIR, { kind: 'attr' }>['value'], ctx: JsxRewriteContext): string[] {
  if (value.kind === 'ternary') return [...foreignRoles(value.then, ctx), ...foreignRoles(value.otherwise, ctx)]
  const written = ctx.writtenValue(value)

  return written === undefined || ROLES.has(String(written)) ? [] : [String(written)]
}

/** The parser keeps `onClick` as `click`. These are the events people write from habit, so that a message has the name as it is written. */
const EVENTS = [
  'onBlur', 'onChange', 'onClick', 'onDoubleClick', 'onFocus', 'onInput', 'onKeyDown', 'onKeyUp', 'onMouseDown', 'onMouseEnter', 'onMouseLeave', 'onMouseMove',
  'onMouseUp', 'onPointerDown', 'onPointerMove', 'onPointerUp', 'onScroll', 'onSubmit', 'onTouchEnd', 'onTouchMove', 'onTouchStart',
]

function writtenName(attr: Attribute, known: readonly string[]): string {
  if (attr.kind === 'attr') return attr.name

  return [...known, ...EVENTS].find((name) => name.toLowerCase() === `on${attr.name}`) ?? `on${attr.name.charAt(0).toUpperCase()}${attr.name.slice(1)}`
}

/** A web spelling under its native name. */
function nativeSpelling(attr: Attribute): Attribute {
  const name = attr.kind === 'attr' ? WEB_NAMES[attr.name] : undefined

  return name === undefined ? attr : { ...attr, name }
}

type Written = Extract<AttrIR, { kind: 'attr' }>

/** `web`, and `shared` where `web` has no value when the app runs. */
function firstWithValue(web: Written, shared: Written | undefined, ctx: JsxRewriteContext): Written {
  if (shared === undefined || ctx.writtenValue(web.value) !== undefined) return web
  if (web.value.kind === 'literal') return shared
  const read = (value: Written['value']): Written['value'] => accessorBody(value, (message) => ctx.report(message))

  return { ...web, value: { kind: 'logical', op: '??', left: read(web.value), right: read(shared.value) } }
}

/** What the emitters get, and what the build says. An attribute with a message only is left out. */
type Lowered = { readonly attr?: Attribute; readonly problem?: string | undefined }

/** What the build says about a `role` that iOS and Android do not have; no answer for one that they have. */
function foreignRole(attr: Attribute, ctx: JsxRewriteContext): Lowered | undefined {
  const foreign = attr.kind === 'attr' && attr.name === 'role' ? foreignRoles(attr.value, ctx) : []
  if (attr.kind !== 'attr' || foreign.length === 0) return undefined
  const roles = foreign.map((role) => `\`role="${role}"\``).join(' and ')
  const problem = `${roles} ${foreign.length > 1 ? 'have' : 'has'} no form on iOS and Android, so they leave it out. They have \`button\`, \`heading\` and \`img\`.`

  // The other role of a choice still arrives.
  return ctx.writtenValue(attr.value) === undefined ? { attr: nativeSpelling(attr), problem } : { problem }
}

/** Whether an attribute without a reading of its own is for the page alone, or for the compiler. */
const isForThePage = (name: string): boolean => name.startsWith('data-') || ['id', 'class', 'key', 'children'].includes(name)

function lowerAttribute(attr: Attribute, primitive: Drawn, el: JsxElementIR, ctx: JsxRewriteContext): Lowered {
  const readings: Readonly<Record<string, Reading>> = { ...(WITHOUT_SHARED.has(primitive) ? {} : SHARED), ...ATTRIBUTES[primitive] }
  const known = Object.keys(readings)
  const name = writtenName(attr, known)
  const foreign = foreignRole(attr, ctx)
  if (foreign !== undefined) return foreign
  const reading = readings[WEB_NAMES[name] ?? name]
  if (reading === 'missing') return { problem: `iOS and Android do not have \`${name}\` here yet, so they leave it out.` }
  if (reading === 'literal' && (attr.kind !== 'attr' || ctx.writtenValue(attr.value) === undefined)) {
    return { problem: `\`${name}\` has to be written out for iOS and Android, as in \`${name}="…"\`, so they leave this value out. To change it while the app runs, choose between two elements with \`<Show>\`.` }
  }
  if (reading !== undefined || isForThePage(name) || arrivesUntyped(primitive, name, el)) return { attr: nativeSpelling(attr) }
  // A hook of a package can hand out a `ref`, and the plugin of that package lowers it.
  if (name === 'ref' && attr.kind === 'attr' && attr.value.kind !== 'arrow') return { attr }
  const advice = instead(primitive, name, WITHOUT_SHARED.has(primitive) ? known : [...known, ...Object.keys(WEB_NAMES)])

  return { problem: `${name.startsWith('aria-') ? `\`${name}\` has no form on iOS and Android, so they leave it out` : `there is no attribute \`${name}\`, so iOS and Android leave it out`}.${advice}` }
}

/** The primitive an element is, by what its tag stands for: a renamed import is one, a component of the app called `Stack` is not. */
function primitiveOf(el: JsxElementIR): Drawn | undefined {
  const binding = bindingOf(el)
  if (binding?.kind !== 'package' || binding.module !== '@pyreon/primitives') return undefined

  return Object.hasOwn(ATTRIBUTES, binding.name) ? (binding.name as Drawn) : undefined
}

export const lowerAttributes: JsxElementRewrite = (el, ctx) => {
  const primitive = primitiveOf(el)
  if (primitive === undefined) return undefined
  const attrs: AttrIR[] = []
  const respelled = new Map<string, Written>()
  for (const attr of el.attrs) {
    if (attr.kind === 'spread') {
      attrs.push(attr)
      continue
    }
    const lowered = lowerAttribute(attr, primitive, el, ctx)
    if (lowered.problem !== undefined) ctx.report(`<${bindingOf(el)?.written ?? el.tag}>: ${lowered.problem}`)
    if (lowered.attr === undefined) continue
    if (lowered.attr !== attr && lowered.attr.kind === 'attr') respelled.set(lowered.attr.name, lowered.attr)
    attrs.push(lowered.attr)
  }
  if (attrs.length === el.attrs.length && respelled.size === 0) return undefined

  // Where an element has both spellings the web's one wins as long as it has a value, as it does in a browser.
  const shared = new Map<string, Written>()
  for (const attr of attrs) if (attr.kind === 'attr' && respelled.has(attr.name) && respelled.get(attr.name) !== attr) shared.set(attr.name, attr)
  const merged = attrs.flatMap((attr) => {
    if (attr.kind !== 'attr' || !respelled.has(attr.name)) return [attr]

    return shared.get(attr.name) === attr ? [] : [firstWithValue(attr, shared.get(attr.name), ctx)]
  })

  return { ...el, attrs: merged }
}

// An attribute of a primitive either reaches iOS and Android, or the build says that it does not and where it is written.
import { describe, expect, it } from 'vitest'
import { ATTRIBUTES } from '../../../../core/primitives/src/native-plugin/attributes'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

type Primitive = keyof typeof ATTRIBUTES
type Target = 'swift' | 'kotlin'
const TARGETS: readonly Target[] = ['swift', 'kotlin']

interface Sample<P extends Primitive> {
  /** What the primitive needs to be drawn at all. */
  readonly with?: string
  readonly children?: string
  /** Where it has to stand. */
  readonly inside?: (element: string) => string
  /** One value per attribute, different from what the platform does without it, and what else it takes for that to show. */
  readonly own: { readonly [A in keyof (typeof ATTRIBUTES)[P]]: Value }
}

type Value = string | readonly [value: string, together: string]

const TEXT = '<Text>a</Text>'
const RUN = '{() => { n.set(1) }}'
const LAYOUT = { background: '"surface"', margin: '{2}', marginX: '{2}', marginY: '{2}', padding: '{2}', paddingX: '{2}', paddingY: '{2}', radius: '"md"' }
const PAINT = { fill: '"primary"', stroke: '"primary"', strokeWidth: ['{3}', 'stroke="primary"'] } as const
const inCanvas = (shape: string): string => `<Canvas width={10} height={10}>${shape}</Canvas>`
const inTabs = (tab: string): string => `<Tabs value={s()} onChange={(v) => s.set(v)}>${tab}</Tabs>`

const SAMPLES: { readonly [P in Primitive]: Sample<P> } = {
  Audio: { with: 'src="https://e.com/a.mp3"', own: { autoPlay: '{true}', loop: '{true}', muted: '{true}', onStatusChange: '{(x) => { n.set(1) }}', src: '"https://e.com/b.mp3"', volume: '{0.5}' } },
  Button: { with: `onPress=${RUN}`, children: 'a', own: { disabled: '{true}', onPress: '{() => { n.set(2) }}', variant: '"danger"' } },
  Canvas: { with: 'width={10} height={10}', own: { background: '"surface"', height: '{20}', width: '{20}' } },
  CanvasCircle: { with: 'cx={1} cy={1} r={1}', inside: inCanvas, own: { ...PAINT, cx: '{2}', cy: '{2}', r: '{2}' } },
  CanvasLine: { with: 'x1={1} y1={1} x2={3} y2={3}', inside: inCanvas, own: { stroke: '"primary"', strokeWidth: '{3}', x1: '{2}', x2: '{2}', y1: '{2}', y2: '{2}' } },
  CanvasPath: { with: 'd="M 0 0 L 1 1"', inside: inCanvas, own: { ...PAINT, d: '"M 0 0 L 2 2"' } },
  CanvasRect: { with: 'x={1} y={1} width={3} height={3}', inside: inCanvas, own: { ...PAINT, height: '{2}', radius: '{2}', width: '{2}', x: '{2}', y: '{2}' } },
  CanvasText: { with: 'x={1} y={1}', children: 'a', inside: inCanvas, own: { fill: '"primary"', size: '{30}', x: '{2}', y: '{2}' } },
  Field: {
    with: 'value={s()} onChangeText={(v) => s.set(v)}',
    own: {
      disabled: '{true}', kind: '"email"', lines: '{4}', max: ['"2027-01-01"', 'kind="date"'], min: ['"2026-01-01"', 'kind="date"'], multiline: '{true}', onChangeText: '{(v) => { n.set(2) }}', onSubmit: RUN, placeholder: '"p"',
      value: '{t()}',
    },
  },
  Gesture: { children: TEXT, own: { onPan: '{(e) => { n.set(1) }}', onPinch: '{(e) => { n.set(1) }}', onRotate: '{(e) => { n.set(1) }}' } },
  Heading: { children: 'a', own: { color: '"primary"', level: '{3}' } },
  Icon: { with: 'name="star"', own: { color: '"primary"', name: '"heart"', size: '"lg"' } },
  Image: { with: 'src="https://e.com/a.png" alt="a"', own: { alt: '"b"', fit: '"contain"', height: '{10}', src: '"https://e.com/b.png"', width: '{10}' } },
  Inline: { children: TEXT, own: { ...LAYOUT, align: '"end"', gap: '{2}', justify: '"between"', wrap: '{true}' } },
  Layer: { children: TEXT, own: { ...LAYOUT, align: '"center"' } },
  Link: { with: 'to="/a"', children: 'a', own: { external: '{true}', to: '"/b"' } },
  Modal: { with: 'open={b()} onClose={() => b.set(false)}', children: TEXT, own: { onClose: RUN, open: '{!b()}' } },
  Press: { with: `onPress=${RUN}`, children: TEXT, own: { disabled: '{true}', onLongPress: RUN, onPress: '{() => { n.set(2) }}', onSwipeDown: RUN, onSwipeLeft: RUN, onSwipeRight: RUN, onSwipeUp: RUN } },
  Scroll: { children: TEXT, own: { ...LAYOUT, axis: '"horizontal"' } },
  Select: {
    with: "value={s()} options={[{ value: 'a', label: 'A' }]} onChange={(v) => s.set(v)}",
    own: { disabled: '{true}', onChange: '{(v) => { n.set(2) }}', options: "{[{ value: 'b', label: 'B' }]}", placeholder: '"p"', value: '{t()}' },
  },
  Spacer: { own: {} },
  Split: { with: 'sidebar={<Text>s</Text>} showDetail={b()} onBack={() => b.set(false)}', children: TEXT, own: { backLabel: '"Back"', onBack: RUN, showDetail: '{!b()}', sidebar: '{<Text>t</Text>}' } },
  Stack: { children: TEXT, own: { ...LAYOUT, align: '"center"', direction: '"row"', gap: '{2}', justify: '"between"', wrap: '{true}' } },
  Tab: { with: 'value="a" label="A"', children: TEXT, inside: inTabs, own: { icon: '"star"', label: '"B"', value: '"b"' } },
  Tabs: { with: 'value={s()} onChange={(v) => s.set(v)}', children: '<Tab value="a" label="A"><Text>a</Text></Tab>', own: { onChange: '{(v) => { n.set(2) }}', router: '{router}', value: '{t()}' } },
  Text: { children: 'a', own: { color: '"primary"', font: '"Inter"', size: '"lg"', truncate: '{true}', weight: '"bold"' } },
  Toggle: { with: 'value={b()} onChange={(v) => b.set(v)}', own: { disabled: '{true}', onChange: '{(v) => { n.set(2) }}', value: '{!b()}' } },
  Transition: {
    with: 'show={b()}',
    children: TEXT,
    own: {
      bounce: ['{0.3}', 'easing="spring"'], duration: '{700}', easing: '"linear"', enterDuration: '{700}', enterEasing: '"linear"', leaveDuration: '{700}', leaveEasing: '"linear"', name: '"scale"', show: '{!b()}',
    },
  },
  TransitionGroup: { children: '<For each={xs()} by={(x) => x}>{(x) => <Text>{x}</Text>}</For>', own: {} },
  Video: {
    with: 'src="https://e.com/a.mp4"',
    own: { autoPlay: '{true}', controls: '{false}', height: '{10}', loop: '{true}', muted: '{true}', onStatusChange: '{(x) => { n.set(1) }}', src: '"https://e.com/b.mp4"', width: '{10}' },
  },
  WebView: {
    with: 'src="https://e.com"',
    own: {
      backNavigation: '{true}', data: '{{ a: 1 }}', domStorage: '{false}', grow: '{true}', html: '"<p>a</p>"', onDownload: '{(d) => { n.set(1) }}', onDownloadError: '{(e) => { n.set(1) }}',
      onError: '{(e) => { n.set(1) }}', onLoad: RUN, onMessage: '{(m) => { n.set(1) }}', reloadKey: '{n()}', saveDownloads: '{false}', src: '"https://e.org"',
    },
  },
}

const SHARED = { 'data-testid': '"id"', accessibilityHidden: '{true}', accessibilityLabel: '"L"', accessibilityRole: '"image"', rotate: '{9}', scale: '{2}', style: '{{ padding: 8 }}', translateX: '{3}', translateY: '{3}' }
const PRIMITIVES = Object.keys(SAMPLES) as Primitive[]

const app = (jsx: string, more = ''): string => `import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { useRouter } from '@pyreon/router'
import { ${PRIMITIVES.join(', ')}, Web } from '@pyreon/primitives'
${more}
export function App(props: { off: boolean; label?: string; hide?: 'true' | 'false'; role?: 'button' | 'heading'; maybe?: boolean; row: { label?: string } }) {
  const router = useRouter()
  const n = signal(0); const s = signal('a'); const t = signal('b'); const b = signal(false); const xs = signal<string[]>(['a'])
  return <Stack>${jsx}</Stack>
}`

const compile = (jsx: string, target: Target, more = ''): { code: string; warnings: readonly string[] } => transform(app(jsx, more), { target, filename: '/app/App.tsx' })

/** The primitive with its sample; one of `attributes` takes the place of what `with` says about it. */
function element(primitive: Primitive, attributes: readonly string[]): string {
  const sample: { with?: string; children?: string; inside?: (e: string) => string } = SAMPLES[primitive]
  const names = attributes.map((a) => a.split('=')[0])
  const given = (sample.with ?? '').split(/ (?=[\w-]+=)/).filter((a) => a !== '' && !names.includes(a.split('=')[0]))
  const all = [...given, ...attributes].map((a) => ` ${a}`).join('')
  const written = sample.children === undefined ? `<${primitive}${all} />` : `<${primitive}${all}>${sample.children}</${primitive}>`

  return sample.inside?.(written) ?? written
}

interface Case {
  readonly name: string
  readonly value: string
  readonly together: readonly string[]
}

const cases = (primitive: Primitive): readonly Case[] =>
  Object.entries<Value>({ ...(SAMPLES[primitive].inside === undefined ? SHARED : {}), ...SAMPLES[primitive].own }).map(([name, value]) =>
    typeof value === 'string' ? { name, value, together: [] } : { name, value: value[0], together: [value[1]] },
  )

/** The names of the attributes that change nothing in what is emitted and that no warning mentions either. */
const silent = (primitive: Primitive, all: readonly Case[], target: Target): readonly string[] =>
  all
    .filter(({ name, value, together }) => {
      const without = compile(element(primitive, together), target)
      const given = compile(element(primitive, [...together, `${name}=${value}`]), target)

      return given.code === without.code && !given.warnings.some((w) => w.includes(name) && !without.warnings.includes(w))
    })
    .map(({ name }) => name)

/** The value, chosen by a signal; a function, an element and an object are not. */
function chosen({ value, ...rest }: Case): Case | undefined {
  const written = value.startsWith('{') ? value.slice(1, -1) : value

  return /^[[{<(]|^router$/.test(written) ? undefined : { ...rest, value: `{b() ? ${written} : ${written}}` }
}

const messages = (jsx: string, more = ''): readonly string[] => {
  const [ios, android] = TARGETS.map((target) => compile(jsx, target, more).warnings.filter((w) => w.startsWith('/app/App.tsx:')))
  // `check` shows a message once when both platforms have it.
  expect(android).toEqual(ios)

  return ios!.map((w) => w.replace(/^\/app\/App\.tsx:\d+:\d+: /, ''))
}

const emitted = (jsx: string, more = ''): readonly string[] => TARGETS.map((target) => compile(jsx, target, more).code)

describe('every attribute of every primitive', () => {
  for (const target of TARGETS) {
    it.each(PRIMITIVES)(`<%s> on ${target}: a value changes the output, or a warning names the attribute`, (primitive) => {
      expect(silent(primitive, cases(primitive), target)).toEqual([])
    })

    it.each(PRIMITIVES)(`<%s> on ${target}: so does a value that changes while the app runs`, (primitive) => {
      expect(silent(primitive, cases(primitive).map(chosen).filter((c) => c !== undefined), target)).toEqual([])
    })
  }
})

describe('what every primitive takes reaches both platforms', () => {
  const shapes: readonly (readonly [Primitive, string])[] = [
    ['Modal', ''], ['Link', ''], ['TransitionGroup', ''], ['Transition', ''], ['Transition', 'duration={700}'], ['Transition', 'leaveEasing="linear"'],
  ]

  it.each(shapes)('<%s %s>', (primitive, beside) => {
    const together = beside === '' ? [] : [beside]
    for (const [name, value] of Object.entries(SHARED)) {
      const attribute = element(primitive, [...together, `${name}=${value}`])
      const [before, now] = [emitted(element(primitive, together)), emitted(attribute)]
      expect(now[0], `${name} on iOS`).not.toBe(before[0])
      expect(now[1], `${name} on Android`).not.toBe(before[1])
      expect(messages(attribute)).toEqual([])
    }
  })

  it('a modal says it on the content, which is there while the modal is open', () => {
    const [ios, android] = emitted('<Modal open={b()} onClose={() => b.set(false)} aria-label="Settings" data-testid="m"><Text>a</Text></Modal>')
    expect(ios).toMatch(/\.sheet\(isPresented: [^{]*\{ b \}[^]*?\)\) \{\n\s+VStack \{\n\s+Text\("a"\)\n\s+\}\.accessibilityElement\(children: \.contain\)\.accessibilityIdentifier\("m"\)\.accessibilityLabel\("Settings"\)\n/)
    expect(android).toMatch(/Dialog\(onDismissRequest = .*\) \{\n\s+Box\(modifier = Modifier\.testTag\("m"\)\.semantics \{ this\.contentDescription = "Settings" \}\) \{/)
  })
})

describe('an attribute that the types do not have and iOS and Android read', () => {
  const layout = PRIMITIVES.filter((p) => SAMPLES[p].inside === undefined && !['Link', 'Modal', 'TransitionGroup'].includes(p))

  it.each(layout)('<%s> keeps the layout attributes', (primitive) => {
    const untyped = Object.entries(LAYOUT).filter(([name]) => !(name in ATTRIBUTES[primitive]))
    for (const [name, value] of untyped) {
      const attribute = element(primitive, [`${name}=${value}`])
      const [before, now] = [emitted(element(primitive, [])), emitted(attribute)]
      expect(now[0], `${name} on iOS`).not.toBe(before[0])
      expect(now[1], `${name} on Android`).not.toBe(before[1])
      expect(messages(attribute)).toEqual([])
    }
  })

  it.each([
    ['<Button', 'onClick', 'onPress', RUN, '>a</Button>'],
    ['<Press', 'onClick', 'onPress', RUN, `>${TEXT}</Press>`],
    ['<Field value={s()}', 'onChange', 'onChangeText', '{(v) => s.set(v)}', ' />'],
  ])('%s %s> is %s', (open, second, first, handler, end) => {
    expect(emitted(`${open} ${second}=${handler}${end}`)).toEqual(emitted(`${open} ${first}=${handler}${end}`))
    expect(messages(`${open} ${second}=${handler}${end}`)).toEqual([])
    expect(messages(`${open} ${first}=${handler} ${second}=${handler}${end}`)).toEqual([expect.stringContaining(`there is no attribute \`${second}\`, so iOS and Android leave it out. Write \`${first}\`.`)])
  })

  it('direction turns an Inline', () => {
    expect(emitted(`<Inline direction="column">${TEXT}</Inline>`)).not.toEqual(emitted(`<Inline>${TEXT}</Inline>`))
    expect(messages(`<Inline direction="column">${TEXT}</Inline>`)).toEqual([])
  })
})

describe('the spellings of the web', () => {
  const same = (web: string, native: string, more = ''): void => {
    expect(messages(`<Text ${web}>a</Text>`, more)).toEqual([])
    expect(emitted(`<Text ${web}>a</Text>`, more)).toEqual(emitted(`<Text ${native}>a</Text>`, more))
  }

  it('aria-label is accessibilityLabel, for a text and for a signal', () => {
    same('aria-label="L"', 'accessibilityLabel="L"')
    same('aria-label={s()}', 'accessibilityLabel={s()}')
    const [ios, android] = emitted('<Text aria-label={s()}>a</Text>')
    expect(ios).toContain('.accessibilityLabel("\\(s)")')
    expect(android).toContain('contentDescription = "${s}"')
  })

  it('aria-hidden is accessibilityHidden, and "false" hides nothing', () => {
    for (const value of ['', '="true"', '={true}', '={"true"}']) same(`aria-hidden${value}`, 'accessibilityHidden')
    for (const value of ['="false"', '={false}']) same(`aria-hidden${value}`, '')
    same('aria-hidden={HIDE}', 'accessibilityHidden', "const HIDE = 'true'")
  })

  it('role is accessibilityRole where that has the role', () => {
    same('role="button"', 'accessibilityRole="button"')
    same('role="heading"', 'accessibilityRole="header"')
    same('role="img"', 'accessibilityRole="image"')
    same('role="image"', 'accessibilityRole="image"')
    same('role={ROLE}', 'accessibilityRole="header"', "const ROLE = 'heading' as const")
  })

  it('the web spelling wins over the shared one, as in a browser', () => {
    const [ios] = emitted('<Text accessibilityLabel="B" aria-label="A">a</Text>')
    expect(ios).toContain('.accessibilityLabel("A")')
    expect(ios).not.toContain('"B"')
  })

  it.each([
    ['a label', 'aria-label={props.label} accessibilityLabel="Close"', '.accessibilityLabel("\\((label ?? "Close"))")', 'this.contentDescription = "${(label ?: "Close")}"'],
    ['accessors', 'accessibilityLabel={() => s()} aria-label={() => props.label}', '.accessibilityLabel("\\((label ?? s))")', 'this.contentDescription = "${(label ?: s)}"'],
    ['two that can be missing', 'aria-label={props.label} accessibilityLabel={props.row.label}', '.pyreonAccessibilityLabel((label ?? row.label))', '.then(((label ?: row.label))?.let {'],
    ['hidden', 'aria-hidden={props.maybe} accessibilityHidden', '.accessibilityHidden((maybe ?? true))', '.then(if ((maybe ?: true)) Modifier'],
    ['hidden, as a text', 'aria-hidden={props.hide} accessibilityHidden={b()}', '.accessibilityHidden((hide.map { hide in hide == "true" } ?? b))', '.then(if (if (hide == null) b else hide == "true") Modifier'],
    ['a role', 'role={props.role} accessibilityRole="header"', '.accessibilityAddTraits((role == nil ? .isHeader : (["button"', '.semantics { if (role == null) { heading() } else { when ('],
    ['a choice of roles', "role={b() ? 'button' : undefined} accessibilityRole=\"header\"", '.accessibilityAddTraits(((b ? "button" : nil) == nil ? .isHeader : (b ? .isButton : [])))', '.semantics { if ((if (b) "button" else null) == null) { heading() } else'],
  ])('the shared spelling stands in while the one of the web has no value: %s', (_, attributes, swift, kotlin) => {
    const jsx = `<Text ${attributes}>a</Text>`
    expect(messages(jsx)).toEqual([])
    const [ios, android] = emitted(jsx)
    expect(ios).toContain(swift)
    expect(android).toContain(kotlin)
  })

  it('so it does where the one of the web is written as missing', () => {
    for (const missing of ['undefined', 'null']) {
      same(`accessibilityLabel="B" aria-label={${missing}}`, 'accessibilityLabel="B"')
      same(`role={${missing}} accessibilityRole="button"`, 'accessibilityRole="button"')
      same(`accessibilityHidden aria-hidden={${missing}}`, 'accessibilityHidden')
    }
    same('accessibilityHidden aria-hidden={false}', '')
  })

  it('data-*, id, class and key are for the page, and nothing is said', () => {
    same('id="x" class="y" data-foo="1" key="k"', '')
  })
})

describe('a warning says where, what and what to write instead', () => {
  it.each([
    ['<Text role="navigation">a</Text>', '<Text>: `role="navigation"` has no form on iOS and Android, so they leave it out. They have `button`, `heading` and `img`.'],
    ['<Text aria-live="polite">a</Text>', '<Text>: `aria-live` has no form on iOS and Android, so they leave it out.'],
    ['<Text aria-lable="x">a</Text>', '<Text>: `aria-lable` has no form on iOS and Android, so they leave it out. Did you mean `aria-label`?'],
    ['<Button onPress={() => {}} onClick={() => {}}>a</Button>', '<Button>: there is no attribute `onClick`, so iOS and Android leave it out. Write `onPress`.'],
    ['<Text onClick={() => {}}>a</Text>', '<Text>: there is no attribute `onClick`, so iOS and Android leave it out. Put the element into `<Press onPress={…}>`.'],
    ['<Stack onPress={() => {}}><Text>a</Text></Stack>', '<Stack>: there is no attribute `onPress`, so iOS and Android leave it out. Put the element into `<Press onPress={…}>`.'],
    ['<Scroll direction="vertical"><Text>a</Text></Scroll>', '<Scroll>: there is no attribute `direction`, so iOS and Android leave it out. Write `axis`.'],
    ['<Text onMouseEnter={() => {}}>a</Text>', '<Text>: there is no attribute `onMouseEnter`, so iOS and Android leave it out.'],
    ['<Text title="x">a</Text>', '<Text>: there is no attribute `title`, so iOS and Android leave it out. For a name that a screen reader reads, write `aria-label`.'],
    ['<Text hidden>a</Text>', '<Text>: there is no attribute `hidden`, so iOS and Android leave it out. Put the element into `<Show when={…}>`.'],
    ['<Stack paddng={2}>{s()}</Stack>', '<Stack>: there is no attribute `paddng`, so iOS and Android leave it out. Did you mean `padding`?'],
    ['<Canvas width={9} height={9}><CanvasRect x={1} y={1} width={2} height={2} strokeWith={2} /></Canvas>', '<CanvasRect>: there is no attribute `strokeWith`, so iOS and Android leave it out. Did you mean `strokeWidth`?'],
    ["<Text role={b() ? 'button' : 'navigation'}>a</Text>", '<Text>: `role="navigation"` has no form on iOS and Android, so they leave it out. They have `button`, `heading` and `img`.'],
    ["<Text role={b() ? 'tab' : 'navigation'}>a</Text>", '<Text>: `role="tab"` and `role="navigation"` have no form on iOS and Android, so they leave it out. They have `button`, `heading` and `img`.'],
  ])('%s', (jsx, message) => {
    expect(messages(jsx)).toEqual([message])
  })

  it('a layout attribute of a modal belongs on a stack inside', () => {
    const modal = (more: string): string => element('Modal', more === '' ? [] : [more])
    expect(messages(modal('padding={2}'))).toEqual(['<Modal>: there is no attribute `padding`, so iOS and Android leave it out. Write it on a `<Stack>` inside.'])
    expect(emitted(modal('padding={2}'))).toEqual(emitted(modal('')))
  })

  it('names the file, the line and the column', () => {
    const [warning] = compile('\n    <Text aria-live="polite">a</Text>', 'swift').warnings
    expect(warning).toMatch(/^\/app\/App\.tsx:10:5: <Text>: /)
  })

  it('takes the tag from the source, and the primitive from what the tag stands for', () => {
    expect(messages('<Row aria-live="polite" />', "import { Stack as Row } from '@pyreon/primitives'")).toEqual(['<Row>: `aria-live` has no form on iOS and Android, so they leave it out.'])
    expect(messages('<Card aria-live="polite" title="x" />', 'function Card(props: { title: string }) { return <Text>{props.title}</Text> }')).toEqual([])
  })

  it('says it once for an element that is parsed for two components', () => {
    const list = compile('<Text aria-live="polite">a</Text>', 'swift').warnings.filter((w) => w.includes('aria-live'))
    expect(list).toHaveLength(1)
  })

  it('says nothing about what only the web draws', () => {
    expect(messages('<Web><Text onClick={() => {}} aria-live="polite">a</Text></Web>')).toEqual([])
    expect(messages('<Web><Text>a</Text></Web><Text aria-live="polite">a</Text>')).toHaveLength(1)
  })
})

describe('aria-label, aria-hidden and role follow what can change', () => {
  it.each([
    ['a label from an accessor', 'aria-label={() => s()}', '', '.accessibilityLabel("\\(s)")', '.semantics { this.contentDescription = "${s}" }'],
    ['a label that can be missing', 'aria-label={props.label}', '', '.pyreonAccessibilityLabel(label)', '.then((label)?.let { Modifier.semantics { this.contentDescription = pyreonOptionalText(it, "") } } ?: Modifier)'],
    ['a label of a field that can be missing', 'accessibilityLabel={props.row.label}', '', '.pyreonAccessibilityLabel(row.label)', '.then((row.label)?.let {'],
    ['a label or none', "aria-label={b() ? 'Open' : undefined}", '', '.pyreonAccessibilityLabel(b ? "Open" : nil)', '.then((if (b) "Open" else null)?.let {'],
    ['a label with a default', "aria-label={props.label ?? 'Save'}", '', '.accessibilityLabel("\\((label ?? "Save"))")', '.semantics { this.contentDescription = "${(label ?: "Save")}" }'],
    ['hidden or nothing', "aria-hidden={b() ? 'true' : undefined}", '', '.accessibilityHidden(b ? true : false)', '.then(if (if (b) true else false) Modifier'],
    ['hidden as one of two texts', "aria-hidden={b() ? 'false' : 'true'}", '', '.accessibilityHidden(b ? false : true)', '.then(if (if (b) false else true) Modifier'],
    ['hidden, a text beside a boolean', "aria-hidden={(b() ? s() : props.off) as 'true'}", '', '.accessibilityHidden(b ? s == "true" : off)', '.then(if (if (b) s == "true" else off) Modifier'],
    ['hidden with a condition before it', "aria-hidden={b() && 'true'}", '', '.accessibilityHidden(b && true)', '.then(if (b && true) Modifier'],
    ['a signal', 'aria-hidden={b()}', '', '.accessibilityHidden(b)', '.then(if (b) Modifier.clearAndSetSemantics { } else Modifier)'],
    ['an accessor', 'aria-hidden={() => b()}', '', '.accessibilityHidden(b)', '.then(if (b) Modifier.clearAndSetSemantics { } else Modifier)'],
    ['a prop', 'accessibilityHidden={props.off}', '', '.accessibilityHidden(off)', '.then(if (off) Modifier'],
    ['a text, as the web reads it', 'aria-hidden={s()}', '', '.accessibilityHidden(s == "true")', '.then(if (s == "true") Modifier'],
    ['a choice of roles', "role={b() ? 'button' : 'img'}", '', '.accessibilityAddTraits((b ? .isButton : .isImage))', '.semantics { if (b) { this.role = Role.Button } else { this.role = Role.Image } }'],
    ['a role or none', "accessibilityRole={b() ? 'header' : undefined}", '', '.accessibilityAddTraits((b ? .isHeader : []))', '.semantics { if (b) { heading() } else {  } }'],
    ['a role that is a text', 'role={s()}', '', '.accessibilityAddTraits((["button": AccessibilityTraits.isButton, "header": .isHeader, "heading": .isHeader, "image": .isImage, "img": .isImage]["\\(s)"] ?? []))', '.semantics { when ("${s}") { "button" -> { this.role = Role.Button }; "header" -> { heading() }'],
  ])('%s', (_, attribute, more, swift, kotlin) => {
    const jsx = `<Text ${attribute}>a</Text>`
    expect(messages(jsx, more)).toEqual([])
    const [ios, android] = emitted(jsx, more)
    expect(ios).toContain(swift)
    expect(android).toContain(kotlin)
  })

  it('a label that is written as missing is not there', () => {
    const plain = emitted('<Text>a</Text>')
    for (const name of ['aria-label', 'accessibilityLabel', 'aria-hidden', 'role']) {
      for (const missing of ['undefined', 'null']) expect(emitted(`<Text ${name}={${missing}}>a</Text>`), `${name}={${missing}}`).toEqual(plain)
    }
  })

  it('what they emit compiles, beside a prop with the name of the platform', () => {
    const source = `import { signal } from '@pyreon/reactivity'
import { Button, Link, Modal, Stack, Text, Transition, TransitionGroup } from '@pyreon/primitives'
type CardRole = 'button' | 'heading'
export function Card(props: { role?: CardRole; contentDescription: string; off?: boolean; hide: 'true' | 'false'; label?: string; row: { label?: string; n?: number }; maybe?: 'true' | 'false' }) {
  const b = signal(false)
  const name = signal<string | null>(null)
  return (
    <Stack aria-label={props.contentDescription} role={props.role} aria-hidden={props.off}>
      <Text role={b() ? 'heading' : 'img'} aria-hidden={props.hide}>a</Text>
      <Text role={b() ? 'heading' : undefined} aria-hidden={!b()}>a</Text>
      <Text role="button" aria-label="b">a</Text>
      <Text aria-hidden={b() ? 'true' : undefined} aria-label={b() ? 'Open' : undefined}>a</Text>
      <Text aria-hidden={b() ? 'true' : 'false'} aria-label={props.label}>a</Text>
      <Text aria-hidden={b() ? undefined : true} aria-label={props.row.label}>a</Text>
      <Text aria-hidden={b() && 'true'} aria-label={name()}>a</Text>
      <Text aria-hidden={props.maybe} accessibilityHidden={b()} aria-label={props.label} accessibilityLabel="Close">a</Text>
      <Text aria-hidden={props.off} accessibilityHidden aria-label={name()} accessibilityLabel={props.label}>a</Text>
      <Text role={props.role} accessibilityRole="header">a</Text>
      <Text role={b() ? 'button' : undefined} accessibilityRole="header" aria-label={() => name()}>a</Text>
      <Text aria-label={props.row.n as unknown as string}>a</Text>
      <Button onPress={() => b.set(true)} aria-label={props.label}>a</Button>
      <Modal open={b()} onClose={() => b.set(false)} aria-label={props.label}><Text>a</Text></Modal>
      <Link to="/b" aria-label={name()}>b</Link>
      <Modal open={b()} onClose={() => b.set(false)} aria-label="Settings" role="img" scale={2} style={{ padding: 8 }}><Text>a</Text><Text>b</Text></Modal>
      <Link to="/a" role={b() ? 'button' : 'img'} style={{ padding: 8 }} translateX={3}>a</Link>
      <Transition show={b()} duration={700} aria-label="c" aria-hidden={b()}><Text>a</Text></Transition>
      <Transition show={b()} leaveEasing="linear" data-testid="t"><Text>a</Text></Transition>
      <TransitionGroup aria-label="d" rotate={9}><Text>a</Text></TransitionGroup>
    </Stack>
  )
}`
    const swift = transform(source, { target: 'swift' })
    const kotlin = transform(source, { target: 'kotlin' })
    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    const [ios, android] = [validateSwiftWithStubs(swift.code), validateKotlin(kotlin.code)]
    if (!ios.skipped) expect(ios.error ?? '').toBe('')
    if (!android.skipped) expect(android.error ?? '').toBe('')
  }, 300_000)
})

describe('a value that has to be written out', () => {
  it('is named where it is not', () => {
    expect(messages("<Scroll axis={b() ? 'horizontal' : 'vertical'}><Text>a</Text></Scroll>")).toEqual([
      '<Scroll>: `axis` has to be written out for iOS and Android, as in `axis="…"`, so they leave this value out. To change it while the app runs, choose between two elements with `<Show>`.',
    ])
  })

  it('a constant is written out, in the file and in the component', () => {
    expect(messages('<Text accessibilityHidden={HIDE}>a</Text>', 'const HIDE = true')).toEqual([])
    const source = `import { Text } from '@pyreon/primitives'
export function App() {
  const first = true
  const hide = first
  return <Text accessibilityHidden={hide}>a</Text>
}`
    for (const target of TARGETS) {
      const { code, warnings } = transform(source, { target })
      expect(warnings).toEqual([])
      expect(code).toMatch(/accessibilityHidden\(true\)|clearAndSetSemantics/)
    }
  })
})

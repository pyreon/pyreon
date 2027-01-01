// A tap anywhere in the box of a `<Press>` calls its handler, on iOS and Android as on the web: on its padding, on its fill and
// in the gap of a `<Spacer>` (#5920). SwiftUI gives a plain button only the taps on what its label draws, so the box belongs to
// the label, with a content shape over all of it. In Compose what stands before `.clickable` in the chain is outside of it.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable, validateSwiftTypecheck } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const SHAPE = '.contentShape(Rectangle())'

/** What a component compiles to that returns `press`, on one line: its statements before it are `before`. */
function emit(press: string, target: Target, before = ''): string {
  const { code, warnings } = transform(
    `import { For, Show } from '@pyreon/core'
import { Icon, Inline, Link, Press, Spacer, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
export function App(props: { title: string; onOpen: () => void }) {
  const rows = signal<{ id: string }[]>([])
  const isOn = signal(false)
  ${before}
  return <Stack>${press}<Text>{rows().length}{isOn() ? 1 : 2}</Text></Stack>
}`,
    { target },
  )
  expect(warnings).toEqual([])

  return code
}

const flat = (code: string): string => code.replace(/\s*\n\s*/g, ' ')

const PRESSES: Record<string, { press: string; before?: string; swift: string; kotlin: string }> = {
  'a row with a gap': {
    press: `<Press onPress={props.onOpen}><Inline><Text>{props.title}</Text><Spacer /></Inline></Press>`,
    swift: `{ HStack(alignment: .top) { Text(verbatim: "\\(title)") Spacer() }${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Box(modifier = Modifier.clickable(onClick = { onOpen() })) { Row {',
  },
  'its padding and its fill': {
    press: `<Press onPress={props.onOpen} style={{ padding: 12, backgroundColor: '#eeeeee', borderRadius: 8 }}><Text>x</Text></Press>`,
    swift: `{ Text("x").padding(12).background(Color(.sRGB, red: 0.933, green: 0.933, blue: 0.933, opacity: 1.000)).cornerRadius(8)${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xFFEEEEEE)).clickable(onClick = { onOpen() }).padding(12.dp)) {',
  },
  'its tokens, with a margin, a name and a transform around them': {
    press: `<Press onPress={props.onOpen} padding={3} background="primary" radius="md" margin={2} scale={2} data-testid="open"><Text>x</Text></Press>`,
    swift: `{ Text("x").padding(12).background(Color(red: 0.1450980392156863, green: 0.38823529411764707, blue: 0.9215686274509803)).cornerRadius(8)${SHAPE} }.buttonStyle(.plain).padding(8).scaleEffect(2).accessibilityIdentifier("open")`,
    kotlin: 'Modifier.scale(2f).padding(8.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF2563EB)).testTag("open").clickable(onClick = { onOpen() }).padding(12.dp)) {',
  },
  'a disabled one': {
    press: `<Press onPress={props.onOpen} disabled padding={3}><Text>x</Text></Press>`,
    swift: `{ Text("x").padding(12)${SHAPE} }.buttonStyle(.plain).disabled(true)`,
    kotlin: 'Modifier.clickable(enabled = false, onClick = { onOpen() }).padding(12.dp)) {',
  },
  'a swipe and a long press': {
    press: `<Press onPress={props.onOpen} onLongPress={props.onOpen} onSwipeLeft={props.onOpen} padding={3}><Text>x</Text></Press>`,
    swift: `{ Text("x").padding(12)${SHAPE} }.buttonStyle(.plain).simultaneousGesture(`,
    kotlin: 'onLongClick = { onOpen() }).pointerInput(Unit) {',
  },
  'several children, which SwiftUI has in a row': {
    press: `<Press onPress={props.onOpen} padding={3}><Text>a</Text><Text>b</Text></Press>`,
    swift: `{ HStack { Text("a") Text("b") }.padding(12)${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Modifier.clickable(onClick = { onOpen() }).padding(12.dp)) {',
  },
  'a condition': {
    press: `<Press onPress={props.onOpen} padding={3}><Show when={isOn()}><Text>a</Text></Show></Press>`,
    swift: `{ HStack { if isOn { Text("a") } }.padding(12)${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Modifier.clickable(onClick = { onOpen() }).padding(12.dp)) {',
  },
  'a list': {
    press: `<Press onPress={props.onOpen}><For each={rows()} by={(r) => r.id}>{(r) => <Text>{r.id}</Text>}</For></Press>`,
    swift: `{ HStack { ForEach(rows, id: \\.id) { r in Text(verbatim: "\\(r.id)") } }${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Modifier.clickable(onClick = { onOpen() })) {',
  },
  'a text without an element': {
    press: `<Press onPress={props.onOpen} padding={3}>Open</Press>`,
    swift: `{ Text("Open").padding(12)${SHAPE} }.buttonStyle(.plain)`,
    kotlin: 'Modifier.clickable(onClick = { onOpen() }).padding(12.dp)) {',
  },
  'a coloured box with nothing in it': {
    press: `<Press onPress={props.onOpen} style={{ width: 24, height: 24, backgroundColor: '#ff0000' }} />`,
    swift: `{ HStack { }.frame(width: 24).frame(height: 24).background(Color(.sRGB, red: 1.000, green: 0.000, blue: 0.000, opacity: 1.000))${SHAPE} }.buttonStyle(.plain)`,
    kotlin: '.background(Color(0xFFFF0000)).clickable(onClick = { onOpen() })) {}',
  },
}

describe.each(TARGETS)('%s: the whole box of a <Press> takes the tap', (target) => {
  it.each(Object.keys(PRESSES))('%s', (name) => {
    const { press, before, [target]: expected } = PRESSES[name]!
    expect(flat(emit(press, target, before))).toContain(expected)
  })

  it.runIf(target === 'swift' ? isSwiftcAvailable() : isKotlincAvailable())('all of them compile', () => {
    for (const [name, { press, before }] of Object.entries(PRESSES)) {
      const code = emit(press, target, before)
      const verdict = target === 'swift' ? validateSwiftWithStubs(code) : validateKotlin(code)
      expect(verdict.error ?? '', name).toBe('')
    }
  }, 300_000)
})

it.runIf(isSwiftUIAvailable())('the iOS SDK takes all of them', () => {
  for (const [name, { press, before }] of Object.entries(PRESSES)) expect(validateSwiftTypecheck(emit(press, 'swift', before)).error ?? '', name).toBe('')
}, 600_000)

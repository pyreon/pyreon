// The compiler rewrites a file as text before it parses it: it renames reserved names, gives component forms and props
// one spelling, and copies hooks and imported types in. A message still names the line and column of the file as written.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'
import { createModuleIndex } from '../module-index'

const TARGETS = ['swift', 'kotlin'] as const
const APP = '/app/App.tsx'
const IMPORTS = "import { Button, Stack, Text } from '@pyreon/primitives'\nimport { signal } from '@pyreon/reactivity'\n"
const TYPES = 'export interface Todo {\n  id: number\n  name: string\n  done: boolean\n}\nexport interface Task {\n  id: number\n  name: string\n}\n'
const HOOKS = "import { signal } from '@pyreon/reactivity'\nexport function useCount() {\n  const n = signal(0)\n  const add = () => n.set(n() + 1)\n  return { n, add }\n}\n"

/** The comparison that no target can answer. The marker stands right before it. */
const REFUSED = '/*@*/top() === null'
const PLAIN = "import { state } from '@pyreon/core/plain'\n"
const TOP = 'const top = signal<string | null | undefined>(null)\n'

/** Sources with `/*@*\/` right before the place that a message is about. */
const sources: Record<string, string> = {
  'no rewriting': `${IMPORTS}${TOP}export function App() {\n  return <Text>{${REFUSED} ? 'a' : 'b'}</Text>\n}`,
  'an imported type': `${IMPORTS}import type { Todo } from './types'\n${TOP}export function App(props: { todo: Todo }) {\n  return <Text>{${REFUSED} ? props.todo.name : 'b'}</Text>\n}`,
  'a hook of another file': `${IMPORTS}import { useCount } from './hooks'\n${TOP}export function App() {\n  const { n, add } = useCount()\n  return <Button onPress={add}>{${REFUSED} ? n() : 1}</Button>\n}`,
  'a hook of the file, above': `${IMPORTS}${TOP}function useName() {\n  const name = signal('x')\n  const longer = signal('y')\n  return { name, longer }\n}\nexport function App() {\n  const { name, longer } = useName()\n  return <Text>{${REFUSED} ? name() : longer()}</Text>\n}`,
  'an arrow component': `${IMPORTS}${TOP}export const App = (props: { name: string }): VNodeChild => {\n  return <Text>{${REFUSED} ? props.name : 'b'}</Text>\n}`,
  'an arrow component without a block': `${IMPORTS}${TOP}export const App = () => <Text>{${REFUSED} ? 'a' : 'b'}</Text>`,
  'an arrow component without a block, in parens': `${IMPORTS}${TOP}const App = (props: { name: string }) => (\n  <Text>{${REFUSED} ? props.name : 'b'}</Text>\n)\nexport { App }`,
  'a default export': `${IMPORTS}${TOP}export default function App() { return <Text>{${REFUSED} ? 'a' : 'b'}</Text> }`,
  'destructured props': `${IMPORTS}${TOP}export function App({ label: text, size = 1 }: { label: string; size?: number }) {\n  return <Stack><Text>{text}</Text><Text>{text}{size}{${REFUSED} ? text : 'b'}</Text></Stack>\n}`,
  'props destructured in the body': `${IMPORTS}${TOP}export function App(props: { label: string; size?: number }) {\n  const { label: text, size = 1 } = props\n  return <Text>{text}{size}{${REFUSED} ? text : 'b'}</Text>\n}`,
  'a name that Swift reserves': `${IMPORTS}import type { Task } from './types'\n${TOP}export function App(props: { task: Task }) {\n  const first: Task = props.task; return <Text>{${REFUSED} ? first.name : 'b'}</Text>\n}`,
  'Plain Mode': `${IMPORTS}${PLAIN}${TOP}export function App() {\n  let count = state(0)\n  return (\n    <Stack>\n      <Text>{count}</Text>\n      <Text>{${REFUSED} ? 'a' : 'b'}</Text>\n    </Stack>\n  )\n}`,
  'Plain Mode, with an imported type': `${IMPORTS}${PLAIN}import type { Todo } from './types'\n${TOP}export function App(props: { todo: Todo }) {\n  let count = state(0)\n  return (\n    <Stack>\n      <Text>{count}{props.todo.name}</Text>\n      <Text>{${REFUSED} ? 'a' : 'b'}</Text>\n    </Stack>\n  )\n}`,
  'all of them': `${IMPORTS}import type { Task, Todo } from './types'\nimport { useCount } from './hooks'\n${TOP}export const App = ({ task: first, todo }: { task: Task; todo: Todo }) => {\n  const { n } = useCount()\n  return <Text>{first.name}{n()}{${REFUSED} ? todo.name : 'b'}</Text>\n}`,
}

const written = (marked: string, mark = '/*@*/') => {
  const at = marked.indexOf(mark) + mark.length
  const before = marked.slice(0, at).split('\n')

  return `${before.length}:${before.at(-1)!.length + 1}`
}

const compile = (source: string, target: (typeof TARGETS)[number]) => {
  const files: Record<string, string> = { [APP]: source, '/app/types.ts': TYPES, '/app/hooks.ts': HOOKS }

  return transform(source, { target, filename: APP, moduleIndex: createModuleIndex({ readModule: (path) => files[path], compiledModules: [APP] }) })
}

describe('an error of the emit names the place in the file as written', () => {
  for (const target of TARGETS) {
    for (const [name, source] of Object.entries(sources)) {
      it(`${target}: ${name}`, () => expect(() => compile(source, target)).toThrow(`[Pyreon] ${APP}:${written(source)}: Native compiler backend`))
    }

    it(`${target}: what stands in a copied hook is at the call of the hook`, () => {
      const source = `${IMPORTS}import { useName } from './name'\nexport function App() {\n  /*@*/const { name } = useName()\n  return <Text>{name()}</Text>\n}`
      const files: Record<string, string> = {
        [APP]: source,
        '/app/name.ts': "import { computed, signal } from '@pyreon/reactivity'\nexport function useName() {\n  const top = signal<string | null | undefined>(null)\n  const name = computed(() => (top() === null ? 'a' : 'b'))\n  return { name }\n}\n",
      }
      const moduleIndex = createModuleIndex({ readModule: (path) => files[path], compiledModules: [APP] })
      expect(() => transform(source, { target, filename: APP, moduleIndex })).toThrow(`[Pyreon] ${APP}:${written(source)}: Native compiler backend`)
    })
  }
})

describe('Windows line ends', () => {
  const windows = (text: string): string => text.replaceAll('\n', '\r\n')
  for (const target of TARGETS) {
    for (const [name, source] of Object.entries(sources)) {
      // In Plain Mode only the line is promised.
      const place = name.startsWith('Plain') ? written(source).split(':')[0]! : written(source)
      it(`${target}: ${name}, an error names the same place`, () => expect(() => compile(windows(source), target)).toThrow(`[Pyreon] ${APP}:${place}`))
      it(`${target}: ${name}, the output is the same`, () => {
        const compiles = source.replace(REFUSED, 'top() == null')
        const [{ code, warnings }, asWritten] = [compile(windows(compiles), target), compile(compiles, target)]
        expect([code.replaceAll('\r', ''), warnings]).toEqual([asWritten.code, asWritten.warnings])
      })
    }
  }
})

describe('a warning names the place in the file as written', () => {
  const marked = `${IMPORTS}import type { Task } from './types'\nexport const App = ({ task: first }: { task: Task }) => {\n  const f = (a: Task): string => a.name; return <Text>{f(first)}{/*@*/first.id satisfies number}{/*@*/new Thing(1)}</Text>\n}`
  const source = marked.replaceAll('/*@*/', '')
  for (const target of TARGETS) {
    it(target, () => {
      const at = source.split('\n').findIndex((l) => l.includes('new Thing')) + 1
      const column = source.split('\n')[at - 1]!.indexOf('new Thing') + 1
      expect(compile(source, target).warnings.join('\n')).toContain(`${at}:${column}`)
    })
  }

  it('a syntax error too', () => {
    expect(() => compile(`${IMPORTS}export function App() {\n  return <Text>{1 +}</Text>\n}`, 'swift')).toThrow(`${APP}:4:20`)
  })
})

describe('an error about what a page or a route runs names both places in the file as written', () => {
  const ROUTER = "import { createRouter, redirect, RouterProvider, RouterView } from '@pyreon/router'\nimport type { Todo } from './types'\nimport { useCount } from './hooks'\n"
  const app = (route: string): string => `function Home() {\n  return <Text>home</Text>\n}\nexport function App() {\n  const router = createRouter({ routes: [{ path: '/', component: Home, ${route} }] })\n  return <RouterProvider router={router}><RouterView /></RouterProvider>\n}`
  // `/*@*\/` stands before the code that decides, `/*#*\/` before the statement or the route that runs it.
  const rows: Record<string, string> = {
    'a `throw` in a component': `export function Page({ todo: first }: { todo: Todo }) {\n  const { n } = useCount()\n  /*#*/if (first.done) /*@*/throw new Error('x')\n  return <Text>{n()}</Text>\n}`,
    'a statement that returns': `export function Page({ todo: first }: { todo: Todo }) {\n  const { n } = useCount()\n  /*#*/if (first.done) { console.log('x'); /*@*/return null }\n  return <Text>{n()}</Text>\n}`,
    'a loader': `function Item({ todo: first }: { todo: Todo }) {\n  const { n } = useCount()\n  return <Text>{first.name}{n()}</Text>\n}\nfunction need() { if (top() === '') /*@*/redirect('/x') }\n${app('loader: /*#*/() => need()')}`,
    'a guard that reads what a statement writes': `function Item({ todo: first }: { todo: Todo }) {\n  return <Text>{first.name}</Text>\n}\n/*@*/top.set('x')\n${app("beforeEnter: () => top() !== ''")}`,
  }
  for (const target of TARGETS) {
    for (const [name, code] of Object.entries(rows)) {
      it(`${target}: ${name}`, () => {
        const source = `${IMPORTS}${ROUTER}${TOP}${code}`
        expect(() => compile(source, target)).toThrow(`(${APP}:${written(source)})`)
        if (source.includes('/*#*/')) expect(() => compile(source, target)).toThrow(`${APP}:${written(source, '/*#*/')}: `)
      })
    }
  }
})

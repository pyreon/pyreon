// Coverage: inline-hooks.ts — copying a sibling's TYPES into the file being compiled, and the hook lookups around it,
// in the shapes the cross-file suites do not write. Read through an in-memory project (the caller at
// /app/src/App.tsx), asserting the rewritten source and the warnings:
//
//   - a type whose closure names the same type twice is copied once;
//   - two siblings whose closures declare the same type DIFFERENTLY: the second copy is refused by name;
//   - a caller that is not on disk copies nothing (it has no directory to resolve from);
//   - a hook module that also declares a class, and one whose export list renames another hook, still yields the hook
//     asked for.
import { describe, expect, it } from 'vitest'
import { inlineCustomHooks } from '../inline-hooks'

function run(files: Record<string, string>, caller: string, onDisk = true) {
  const all: Record<string, string> = { ...files }
  if (onDisk) all['/app/src/App.tsx'] = caller
  const readModule = (p: string): string | undefined => all[p]

  return inlineCustomHooks(caller, '/app/src/App.tsx', { readModule })
}

describe('copied types', () => {
  it('a type named twice in a closure is copied once, with the type it names', () => {
    const out = run(
      { '/app/src/types.tsx': 'export type Tag = { name: string }\nexport type Post = { a: Tag; b: Tag; tags: Tag[] }\n' },
      `import { Post } from './types'
import { Text } from '@pyreon/primitives'
export function App(props: { post: Post }) { return <Text>{props.post.a.name}</Text> }
`,
    )
    expect(out).not.toBeNull()
    expect(out!.code.match(/type Tag = \{ name: string \}/g)).toHaveLength(1)
    expect(out!.code).toContain('type Post = { a: Tag; b: Tag; tags: Tag[] }')
    expect(out!.code).not.toContain("from './types'")
    expect(out!.warnings).toEqual([])
  })

  it('the same type declared differently by two siblings: the second copy is refused by name', () => {
    const out = run(
      {
        '/app/src/a.tsx': 'export type Me = { id: string }\nexport type Card = { me: Me }\n',
        '/app/src/b.tsx': 'export type Me = { id: number }\nexport type Row = { me: Me }\n',
      },
      `import { Card } from './a'
import { Row } from './b'
import { Text } from '@pyreon/primitives'
export function App(props: { card: Card; row: Row }) { return <Text>{props.card.me.id}</Text> }
`,
    )
    // The first pass refuses the conflicting copy; the next pass (with `Me` now in the file) names it again from there.
    expect(out!.warnings).toEqual([
      "The type `Row` imported from './b' cannot be copied in for native: `Me` is copied in from two modules that declare it differently.",
      "The type `Row` imported from './b' cannot be copied in for native: `Me` is already declared differently in this file.",
    ])
    expect(out!.code).toContain('type Me = { id: string }')
    expect(out!.code).not.toContain('type Me = { id: number }')
  })

  it('a caller compiled from memory (not on disk) copies nothing', () => {
    const out = run(
      { '/app/src/types.tsx': 'export type Tag = { name: string }\n' },
      `import { Tag } from './types'
import { Text } from '@pyreon/primitives'
export function useTag(t: Tag) { return t.name }
export function App(props: { tag: Tag }) { const n = useTag(props.tag); return <Text>{n}</Text> }
`,
      false,
    )
    expect(out?.code ?? '').not.toContain('type Tag =')
  })
})

describe('hook lookup in a sibling', () => {
  it('a hook module that declares a class and renames another hook in its export list still yields the asked hook', () => {
    const out = run(
      {
        '/app/src/hooks.tsx': `import { signal } from '@pyreon/reactivity'
class Counter { n = 0 }
function useInner() { const n = signal(0); return n }
function useCount() { const c = signal(0); return c }
export const counter = new Counter()
export { useInner as useRenamed, useCount }
`,
      },
      `import { useCount } from './hooks'
import { Text } from '@pyreon/primitives'
export function App() {
  const c = useCount()
  return <Text>{String(c())}</Text>
}
`,
    )
    expect(out).not.toBeNull()
    expect(out!.warnings.join('\n')).not.toContain('cannot be inlined')
    expect(out!.code).toContain('const c = signal(0)')
    expect(out!.code).not.toContain("import { useCount } from './hooks'")
  })
})

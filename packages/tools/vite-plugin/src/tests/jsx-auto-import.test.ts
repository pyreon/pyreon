// Phase D2 — JSX-auto-import for canonical primitives.
//
// Tests the regex-based scan + import-injection pass that lets ONE
// `.tsx` source compile on web (needs `import { Stack, ... } from
// '@pyreon/primitives'`) AND native (PMTC compiler resolves bare tags
// via its own table — imports are no-ops). Pass shape: scan JSX tag
// references → diff against already-imported / locally-declared names
// → inject ONLY the missing names, either by extending an existing
// `@pyreon/primitives` import or prepending a new line.
//
// These tests target the helper directly (not the full plugin) for
// fast feedback. Plugin integration is covered by the e2e
// `native-todomvc-web` suite, which exercises a real Vite build.

import { describe, expect, it } from 'vitest'
import pyreonPlugin from '../index'
import type { Plugin } from 'vite'

// Run a Vite plugin's `transform` hook directly. The plugin's `config`
// hook isn't strictly necessary for the auto-import scan, but its
// `transform` hook isn't typed for direct invocation in TS. The cast
// here is the standard pattern across the test suite.
async function runTransform(
  plugin: Plugin,
  code: string,
  id = '/proj/src/test.tsx',
): Promise<string> {
  const xform = plugin.transform as
    | ((this: unknown, code: string, id: string, opts?: { ssr?: boolean }) => Promise<{ code: string } | string | null | undefined>)
    | undefined
  if (!xform) throw new Error('plugin has no transform hook')
  const ctx = {
    addWatchFile: () => {},
    resolve: () => null,
    warn: () => {},
    info: () => {},
    error: () => {},
  }
  const result = await xform.call(ctx, code, id)
  if (typeof result === 'string') return result
  if (result && typeof result === 'object' && 'code' in result) return result.code

  return code
}

describe('Phase D2 — JSX auto-import for canonical primitives', () => {
  it('injects new import line when no @pyreon/primitives import exists', async () => {
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <Stack><Text>Hello</Text></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    // Both names land in a sorted, single import line.
    expect(out).toContain(`import { Stack, Text } from '@pyreon/primitives'`)
  })

  it('extends an existing @pyreon/primitives import with missing names', async () => {
    const plugin = pyreonPlugin()
    const input = `
      import { Button } from '@pyreon/primitives'
      export function App() {
        return <Stack><Button>OK</Button><Text>hi</Text></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    // Original Button preserved, new names merged + sorted.
    expect(out).toContain(`import { Button, Stack, Text } from '@pyreon/primitives'`)
    // No duplicate import line.
    expect(out.match(/from '@pyreon\/primitives'/g)?.length).toBe(1)
  })

  it('injects <TransitionGroup> from @pyreon/runtime-dom (bare tag, web-only)', async () => {
    // A shared multi-platform source uses `<TransitionGroup>` BARE — it must
    // NOT `import … from '@pyreon/runtime-dom'` itself (PMTC classifies any such
    // file as web-only and skips its native emit). The web value is injected
    // here instead, same as For/Show from @pyreon/core.
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <TransitionGroup><Stack>x</Stack></TransitionGroup>
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { TransitionGroup } from '@pyreon/runtime-dom'`)
    // Stack still comes from primitives (multi-source injection).
    expect(out).toContain(`import { Stack } from '@pyreon/primitives'`)
  })

  it('does NOT shadow local-declared names', async () => {
    const plugin = pyreonPlugin()
    const input = `
      function Button(_props: unknown) { return null }
      export function App() {
        return <Stack><Button>x</Button></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    // Stack auto-imported, Button preserved as local (not re-imported).
    expect(out).toContain(`import { Stack } from '@pyreon/primitives'`)
    expect(out).not.toContain(`import { Button`)
    expect(out).not.toContain(`Button, Stack`)
  })

  it('does NOT shadow a DESTRUCTURED local binding', async () => {
    // The shape that made a real app unbuildable: a form factory returning
    // named components. `const { Form, Text } = createForm(schema)` binds
    // `Text` locally, but the shadow scan required the name immediately after
    // the keyword, so the auto-import injected a colliding
    // `import { Text } from '@pyreon/primitives'` and the build died with
    // `Identifier 'Text' has already been declared` — pointing at a line the
    // author never wrote.
    const plugin = pyreonPlugin()
    const input = `
      import { createForm } from '@acme/forms'
      const { Form, Text, Textarea } = createForm({})
      export function TagForm() {
        return <Form><Text name="key" /><Stack>x</Stack></Form>
      }
    `
    const out = await runTransform(plugin, input)
    // Stack is genuinely missing and still auto-imported...
    expect(out).toContain(`import { Stack } from '@pyreon/primitives'`)
    // ...while Text, which is already bound, is left alone.
    expect(out).not.toContain(`import { Text`)
    expect(out).not.toContain(`Stack, Text`)
    expect(out).not.toContain(`Text, Stack`)
  })

  it('does NOT shadow an ARRAY-destructured local binding', async () => {
    const plugin = pyreonPlugin()
    const input = `
      const [Text, setText] = makePair()
      export function App() {
        return <Stack><Text /></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Stack } from '@pyreon/primitives'`)
    expect(out).not.toContain(`import { Text`)
  })

  it('does NOT auto-import a name that is already imported from another source', async () => {
    const plugin = pyreonPlugin()
    const input = `
      import { Button } from './my-button'
      export function App() {
        return <Stack><Button>x</Button></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    // Stack auto-imported, Button kept from its original source.
    expect(out).toContain(`import { Stack } from '@pyreon/primitives'`)
    // ./my-button import preserved.
    expect(out).toContain(`import { Button } from './my-button'`)
    // The @pyreon/primitives import contains only Stack (NOT Button).
    // Match the specific import line shape to avoid false positives
    // from the JSX body's `<Button>` reference.
    expect(out).not.toMatch(/import\s*\{[^}]*\bButton\b[^}]*\}\s*from\s*'@pyreon\/primitives'/)
  })

  it('skips non-canonical-primitive JSX tag names', async () => {
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <Custom><AnotherThing>x</AnotherThing></Custom>
      }
    `
    const out = await runTransform(plugin, input)
    // No @pyreon/primitives import injection — neither tag is in the
    // canonical-primitive name set.
    expect(out).not.toContain('@pyreon/primitives')
  })

  it('handles self-closing tags', async () => {
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <Field value="" onChangeText={() => {}} />
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Field } from '@pyreon/primitives'`)
  })

  it('handles tags with attributes', async () => {
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <Stack gap={2} padding={4}><Text>x</Text></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Stack, Text } from '@pyreon/primitives'`)
  })

  it('preserves untouched code when no canonical primitives are used', async () => {
    const plugin = pyreonPlugin()
    const input = `
      export function App() {
        return <div>plain dom</div>
      }
    `
    const out = await runTransform(plugin, input)
    // No injection — nothing to add.
    expect(out).not.toContain('@pyreon/primitives')
  })

  it('respects opt-out via { jsxAutoImport: false }', async () => {
    const plugin = pyreonPlugin({ jsxAutoImport: false })
    const input = `
      export function App() {
        return <Stack><Text>x</Text></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).not.toContain('@pyreon/primitives')
  })

  it('supports a custom source via a single-entry mappings option', async () => {
    const plugin = pyreonPlugin({
      jsxAutoImport: { mappings: [{ source: '@my/primitives', names: ['Box', 'Row'] }] },
    })
    const input = `
      export function App() {
        return <Box><Row>x</Row></Box>
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Box, Row } from '@my/primitives'`)
  })

  it('a mapping with no names imports nothing', async () => {
    const plugin = pyreonPlugin({ jsxAutoImport: { mappings: [{ source: '@my/primitives', names: [] }] } })
    const out = await runTransform(plugin, `export function App() { return <Box>x</Box> }`)
    expect(out).not.toContain('@my/primitives')
  })

  it('supports multi-source via mappings option', async () => {
    const plugin = pyreonPlugin({
      jsxAutoImport: {
        mappings: [
          { source: '@my/primitives', names: ['Box', 'Row'] },
          { source: '@my/control', names: ['Each', 'When'] },
        ],
      },
    })
    const input = `
      export function App() {
        return (
          <Box>
            <Each>
              <Row>x</Row>
            </Each>
            <When>visible</When>
          </Box>
        )
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Box, Row } from '@my/primitives'`)
    expect(out).toContain(`import { Each, When } from '@my/control'`)
  })

  it('default mappings include For + Show from @pyreon/core', async () => {
    const plugin = pyreonPlugin()
    const input = `
      const items = [1, 2, 3]
      const visible = true
      export function App() {
        return (
          <Stack>
            <For each={items} by={(i) => i}>
              {(i) => <Text>{i}</Text>}
            </For>
            <Show when={visible}>
              <Text>Yes</Text>
            </Show>
          </Stack>
        )
      }
    `
    const out = await runTransform(plugin, input)
    expect(out).toContain(`import { Stack, Text } from '@pyreon/primitives'`)
    expect(out).toContain(`import { For, Show } from '@pyreon/core'`)
  })

  it('skips already-imported canonical names without re-extending', async () => {
    const plugin = pyreonPlugin()
    const input = `
      import { Stack, Text } from '@pyreon/primitives'
      export function App() {
        return <Stack><Text>x</Text></Stack>
      }
    `
    const out = await runTransform(plugin, input)
    // No duplicate import line; original import preserved verbatim
    // (no shape change because nothing new to inject).
    expect(out.match(/import \{ Stack, Text \} from '@pyreon\/primitives'/g)?.length).toBe(1)
  })

  it('handles aliased imports correctly', async () => {
    const plugin = pyreonPlugin()
    const input = `
      import { Stack as Container } from '@pyreon/primitives'
      export function App() {
        return <Container><Text>x</Text></Container>
      }
    `
    const out = await runTransform(plugin, input)
    // Stack is aliased to Container, not used as <Stack> — only
    // <Container> appears in JSX. Text is used and not imported,
    // so it's auto-imported. The existing import is EXTENDED in place
    // (single import line with both alias + new name).
    expect(out).toMatch(/import\s*\{[^}]*Stack\s+as\s+Container[^}]*\}\s*from\s*'@pyreon\/primitives'/)
    expect(out).toMatch(/import\s*\{[^}]*\bText\b[^}]*\}\s*from\s*'@pyreon\/primitives'/)
  })
})


// ─── String / template masking ──────────────────────────────────────────────
//
// `_maskCommentsAndStrings` masked ONLY comments, despite its name and its
// call-site comment both claiming strings too. So a primitive name written in
// ANY string — a diagnostic message, a doc example, a template literal — read
// as real JSX usage and injected an import for a package the file's own
// package may not depend on, breaking the build.
//
// Found for real: an error message in `@pyreon/feature` reading
// `[Pyreon] <Field name="${…}">` injected `import { Field } from
// '@pyreon/primitives'` and failed SEVEN CI checks with
// `Rolldown failed to resolve import "@pyreon/primitives"`.
describe('auto-import ignores primitive names inside strings', () => {
  const cases: Array<[string, string]> = [
    ['double-quoted string', 'const s = "<Text foo>"'],
    ['single-quoted string', "const s = '<Text foo>'"],
    ['template literal', 'const s = `<Text foo>`'],
    ['template with an interpolation', 'const s = `<Text name="${x}">`'],
    ['nested template', 'const s = `a${`<Text b>`}c`'],
  ]
  for (const [name, src] of cases) {
    it(`does not inject for a name in a ${name}`, async () => {
      const out = await runTransform(pyreonPlugin(), src)
      expect(out).not.toContain('@pyreon/primitives')
    })
  }

  it('STILL injects for real usage that follows a string', async () => {
    const src = 'const s = "just text"\nexport const V = () => <Text>hi</Text>'
    const out = await runTransform(pyreonPlugin(), src)
    expect(out).toContain("import { Text } from '@pyreon/primitives'")
  })

  it('STILL injects when a nested template precedes real usage', async () => {
    const src = 'const s = `a${`b`}c`\nexport const V = () => <Text>hi</Text>'
    const out = await runTransform(pyreonPlugin(), src)
    expect(out).toContain('@pyreon/primitives')
  })

  it('handles an escaped backtick inside a nested template', async () => {
    // The nested-template skip has its own escape handling: without it, the
    // escaped backtick would be read as the nested literal's terminator and
    // the scan would resynchronise on the wrong character.
    const src = 'const s = `a${`b\\`c`}d`\nexport const V = () => <Text>hi</Text>'
    const out = await runTransform(pyreonPlugin(), src)
    expect(out).toContain('@pyreon/primitives')
  })

  it('an escaped quote does not end a string early', async () => {
    const src = 'const s = "a\\"<Text b>"\nexport const V = () => <Stack/>'
    const out = await runTransform(pyreonPlugin(), src)
    // `Text` lives entirely inside the string, so only `<Stack/>` is real
    // usage. Assert on the INJECTED IMPORT LINE — the source itself still
    // contains the word `Text`, so a whole-output check proves nothing.
    const importLine = out.split('\n').find((l) => l.includes('@pyreon/primitives')) ?? ''
    expect(importLine).toContain('Stack')
    expect(importLine).not.toContain('Text')
  })

  it('an apostrophe in a comment does not blind the scanner to later usage', async () => {
    // Comments are masked first, so a comment apostrophe can never open a
    // string. A stray quote in real CODE must not swallow the rest of the file
    // either — which is why an unterminated string stops at the newline.
    const src = "// don't\nexport const V = () => <Text>hi</Text>"
    const out = await runTransform(pyreonPlugin(), src)
    expect(out).toContain('@pyreon/primitives')
  })
})

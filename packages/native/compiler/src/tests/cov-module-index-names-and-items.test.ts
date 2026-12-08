// Coverage: module-index.ts — names and declarations of cross-file resolution the other suites do not write, compiled
// from memory the way the CLI compiles a project (one index per target, every file with its path):
//
//   - an export and an import spelled as STRING names (`export { Panel as "Panel" }`, `import { "Panel" as Panel }`);
//   - a default import through `export *` (which never re-exports a default) is named;
//   - an import of the file itself (`import { helper2 as h2 } from './App'`) resolves to its own declaration, so the
//     import graph skips it, and the alias is named;
//   - a store that is not named like a hook (`authStore`) is a shared module item of its sibling, lowered here.
import { describe, expect, it } from 'vitest'
import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

const FILES: Record<string, string> = {
  '/app/src/Panel.tsx': `import { Text } from '@pyreon/primitives'\nfunction Panel(props: { label: string }) { return <Text>{props.label}</Text> }\nexport { Panel as "Panel" }\n`,
  '/app/src/barrel.tsx': `export * from './Panel'\n`,
  '/app/src/store.tsx': `import { signal } from '@pyreon/reactivity'\nimport { defineStore } from '@pyreon/store'\nexport const authStore = defineStore('auth', () => { const token = signal(''); return { token } })\n`,
  '/app/src/App.tsx': `import { Stack, Text } from '@pyreon/primitives'
import { "Panel" as Panel } from './Panel'
import Card from './barrel'
import { authStore } from './store'
import { helper2 as h2 } from './App'
export function helper2() { return 1 }
export function App() {
  const auth = authStore()
  return <Stack><Panel label="x" /><Card /><Text>{String(h2())}</Text><Text>{auth.store.token()}</Text></Stack>
}
`,
}

function compileApp(target: 'swift' | 'kotlin') {
  const readModule = (p: string): string | undefined => FILES[p]
  const compiledModules = Object.keys(FILES)
  const moduleIndex = createModuleIndex({ readModule, compiledModules })
  for (const p of compiledModules) if (p !== '/app/src/App.tsx') transform(FILES[p]!, { target, filename: p, moduleIndex })

  return transform(FILES['/app/src/App.tsx']!, { target, filename: '/app/src/App.tsx', moduleIndex })
}

describe('cross-file names and items', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(target, () => {
      const { code, warnings } = compileApp(target)
      // The string-named export resolves: the component is called with its declared props.
      expect(code).toContain(target === 'swift' ? 'Panel(label: "x")' : 'Panel(label = "x")')
      // The store a sibling declares lowers here through its singleton.
      expect(code).toContain(target === 'swift' ? 'PyreonStore_auth.shared.token' : 'PyreonStore_auth.token')
      expect(warnings).toContain(
        "`Card` is imported from './barrel', which exports nothing named `default`, so nothing declares it natively and every use of it here fails to build.",
      )
      expect(warnings.some((w) => w.startsWith("`h2` is imported from './App' under another name than"))).toBe(true)
      expect(warnings).toHaveLength(2)
    })
  }
})

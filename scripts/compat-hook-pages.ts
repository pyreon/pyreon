/**
 * Pages for the compat e2e that use the hooks of the framework they stand for.
 *
 * The `app` template keeps its state in Pyreon signals, also with `--compat`.
 * A signal works in a component the compat layer never saw, so the suite was
 * green while the first `useState` in a page threw (every route component was
 * mounted without its wrapper). `scaffold-smoke` adds these to a compat scaffold:
 * each file a route can have, with a hook at its top.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type HookCompat = 'react' | 'preact' | 'vue' | 'solid'

interface Hooks {
  from: string
  state: string
  mounted: string
  /** The count, as a child. */
  read: (label: string) => string
  add: string
}

const reactLike = (from: string): Hooks => ({
  from: `import { useEffect, useState } from '${from}'`,
  state: 'const [count, setCount] = useState(0)',
  mounted: "useEffect(() => {\n    document.documentElement.dataset.mounted = 'yes'\n  }, [])",
  read: (label) => `{\`${label} \${count}\`}`,
  add: 'setCount(count + 1)',
})

const HOOKS: Record<HookCompat, Hooks> = {
  react: reactLike('react'),
  preact: reactLike('preact/hooks'),
  vue: {
    from: "import { onMounted, ref } from 'vue'",
    state: 'const count = ref(0)',
    mounted: "onMounted(() => {\n    document.documentElement.dataset.mounted = 'yes'\n  })",
    read: (label) => `{() => \`${label} \${count.value}\`}`,
    add: 'count.value++',
  },
  solid: {
    from: "import { createSignal, onMount } from 'solid-js'",
    state: 'const [count, setCount] = createSignal(0)',
    mounted: "onMount(() => {\n    document.documentElement.dataset.mounted = 'yes'\n  })",
    read: (label) => `{() => \`${label} \${count()}\`}`,
    add: 'setCount(count() + 1)',
  },
}

/** `path → source` of the pages, below `src/routes/`. */
export function hookPages(compat: HookCompat): Record<string, string> {
  const { from, state, mounted, read, add } = HOOKS[compat]
  const button = (id: string): string =>
    `<button\n      type="button"\n      id="${id}"\n      onClick={() => {\n        ${add}\n      }}\n    >\n      ${read(id)}\n    </button>`
  const part = (id: string): string => {
    const only = from.replace(/\{ (.*) \}/, (_, names: string) => `{ ${names.split(', ').filter((n) => state.includes(n)).join(', ')} }`)

    return `${only}\n\nexport default function Hooks_${id}() {\n  ${state}\n\n  return (\n    ${button(id)}\n  )\n}\n`
  }

  return {
    'hooks/_layout.tsx': part('layout')
      .replace('\n\nexport default function Hooks_layout', "\nimport { RouterView } from '@pyreon/router'\n\nexport function layout")
      .replace(`    ${button('layout')}\n`, `    <section>\n      ${button('layout').replace(/\n/g, '\n  ')}\n      <RouterView />\n    </section>\n`),
    'hooks/index.tsx': part('page')
      .replace(/^import .*\n/, `${from}\nimport { Link } from '@pyreon/zero/link'\n`)
      .replace(`  ${state}\n`, `  ${state}\n  ${mounted}\n`)
      .replace(`    ${button('page')}\n`, `    <div>\n      ${button('page').replace(/\n/g, '\n  ')}\n      <Link href="/hooks/slow">slow</Link>\n      <Link href="/hooks/broken">broken</Link>\n    </div>\n`),
    'hooks/_error.tsx': part('error'),
    'hooks/_loading.tsx': part('loading'),
    'hooks/_404.tsx': part('missing'),
    'hooks/broken.tsx':
      "export const loader = async () => {\n  throw new Error('no data')\n}\n\nexport default function Broken() {\n  return <p>never</p>\n}\n",
    // No loader: while one runs, the page before stays. The loading page is for the code, which the test holds back.
    'hooks/slow.tsx': 'export default function Slow() {\n  return <p id="slow">slow is here</p>\n}\n',
  }
}

export function writeHookPages(projectDir: string, compat: HookCompat): void {
  for (const [file, source] of Object.entries(hookPages(compat))) {
    const path = join(projectDir, 'src/routes', file)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, source)
  }
}

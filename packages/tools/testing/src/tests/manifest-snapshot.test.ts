import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — @pyreon/testing snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/testing](https://pyreon.dev/docs/reference/testing): Testing-Library-compatible test kit for Pyreon — render/cleanup/renderHook + the full @testing-library/dom surface + reactive-graph matchers (peer: @pyreon/runtime-dom, @pyreon/reactivity). The main \`@pyreon/testing\` entry registers nothing. Add \`@pyreon/testing/vitest\` to your vitest \`setupFiles\`: after each test it runs \`cleanup()\` and \`resetScope('test')\`, which empties the state of every loaded Pyreon package (stores, query clients, toasts, permissions, storage) and of what the app added with \`registerReset()\`, and it extends \`expect\` with jest-dom matchers. Otherwise call both yourself in \`afterEach\`."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/testing — Testing

      The official test kit for Pyreon — a thin adapter over \`@testing-library/dom\` (the shared foundation under React/Vue/Solid/Svelte Testing Library), so the whole Testing-Library API you already know works verbatim, PLUS Pyreon-native additions. Pyreon-native: \`render\` (mounts a Pyreon VNode via \`@pyreon/runtime-dom\`), \`cleanup\`, \`renderHook\`, and REACTIVE-GRAPH matchers (\`expectSignal\` / \`expectEffect\` / \`expectGarbageCollected\` / \`expectNoReactiveLeak\`) that read Pyreon's fine-grained reactive graph to assert things no DOM-only testing library can express (fire counts, effect re-runs, retained-node leaks). Re-exported verbatim from \`@testing-library/dom\`: \`screen\`, \`fireEvent\`, \`waitFor\`, \`within\`, every \`getBy*\`/\`queryBy*\`/\`findBy*\` query, \`prettyDOM\`, \`configure\`, etc. — with the ecosystem's battle-tested ARIA + accessible-name edge-case handling. PLUS library-specific helper SUBPATHS (each gated on its optional peer, so the main entry stays dependency-light): \`@pyreon/testing/form\` (\`renderForm\`/\`fillForm\`/\`submitForm\`/\`expectForm\`), \`/ui\` (\`withTheme\`/\`expectComputedStyle\`), \`/router\` (\`withRouter\`/\`expectRouter\`), \`/i18n\` (\`withI18n\`), \`/toast\` (\`expectToast\`/\`findToast\`), \`/query\` (\`withQueryClient\`/\`createTestQueryClient\`). The \`withX()\` helpers go into one list, \`render(ui, { wrap: [app, query, theme] })\`, first one outermost. The \`@pyreon/testing/vitest\` setup file unmounts everything and runs \`resetScope('test')\` after each test, so no test starts with the state another one left. Distinct from the PRIVATE framework-internal \`@pyreon/test-utils\`.

      \`\`\`typescript
      import { render, screen, fireEvent, cleanup } from '@pyreon/testing'
      import { signal } from '@pyreon/reactivity'

      // Testing-Library API works exactly as you know it:
      test('counter increments', () => {
        render(<Counter />)
        fireEvent.click(screen.getByRole('button', { name: 'Increment' }))
        expect(screen.getByText('Count: 1')).toBeInTheDocument()
      })

      // Auto-cleanup: add '@pyreon/testing/vitest' to vitest setupFiles,
      // or call cleanup() yourself in afterEach.
      afterEach(cleanup)

      // Reactive-graph matchers — assertions a DOM-only library cannot make:
      import { expectSignal, expectEffect, expectNoReactiveLeak } from '@pyreon/testing'
      import { computed, effect } from '@pyreon/reactivity'

      test('computed recomputes exactly once per change', () => {
        const qty = signal(1)
        const total = computed(() => qty() * 10)
        total() // materialize (the first computation counts)
        qty.set(2)
        expectSignal(total).toHaveRecomputedTimes(2)  // first computation + one recompute, no thrash
      })

      test('effect re-runs only when its dep changes', () => {
        const a = signal(0), b = signal(0)
        const e = effect(() => { a() })
        expectEffect(e).toReRunWhen(() => a.set(1))
        expectEffect(e).notToReRunWhen(() => b.set(1))
      })
      \`\`\`

      > **Peer deps**: @pyreon/runtime-dom, @pyreon/reactivity
      >
      > **Auto-cleanup needs the /vitest setup entry**: The main \`@pyreon/testing\` entry registers nothing. Add \`@pyreon/testing/vitest\` to your vitest \`setupFiles\`: after each test it runs \`cleanup()\` and \`resetScope('test')\`, which empties the state of every loaded Pyreon package (stores, query clients, toasts, permissions, storage) and of what the app added with \`registerReset()\`, and it extends \`expect\` with jest-dom matchers. Otherwise call both yourself in \`afterEach\`.
      >
      > **An unhandled error of the page fails the run**: With \`@pyreon/testing/vitest\` in your \`setupFiles\`, an error in a binding, a listener or an effect that no error handler takes fails the test run, in happy-dom as in a browser. Vitest names the test that was running but does not mark it as failed, and it counts nothing while the test has its own \`error\` listener on \`window\`. A test that expects such an error collects it with \`setErrorHandler()\`.
      >
      > **Queries resolve from baseElement, not container**: \`render()\` binds the query set to \`baseElement\` (\`document.body\`), so Portal/Overlay/Modal content mounted outside the returned \`container\` is still findable (matches @testing-library/react). For container-scoped assertions, use \`within(result.container)\`.
      >
      > **Reactive matchers are dev/test-only**: \`expectSignal\` / \`expectEffect\` read Pyreon's reactive graph, which is tree-shaken out under \`NODE_ENV === "production"\`. They throw on a non-reactive target rather than silently passing. Materialize a lazy computed (call it, or mount a reader) before asserting its fire count.
      >
      > **GC matchers require --expose-gc**: \`expectGarbageCollected\` / \`expectNoReactiveLeak\` need \`globalThis.gc\`. Pass \`execArgv: ["--expose-gc"]\` to your vitest pool; without it both throw an actionable error (never a false pass). Both are async — always \`await\` them.
      >
      > **Library helpers live on subpaths, gated on optional peers**: The \`/form\` \`/ui\` \`/router\` \`/i18n\` \`/toast\` \`/query\` helpers are NOT re-exported from the main entry — each subpath statically imports its library, which is an OPTIONAL peer. Import \`@pyreon/testing/form\` only when \`@pyreon/form\` is installed; the main entry stays dependency-light. Compose providers in one list: \`render(ui, { wrap: [app, query, theme] })\`.
      >
      > **Distinct from @pyreon/test-utils**: \`@pyreon/testing\` is the PUBLIC test kit. \`@pyreon/test-utils\` is a PRIVATE framework-internal package (initTestConfig, accessInternal, mountReactive, …) — not for app tests.
      "
    `)
  })

  it('renders to MCP api-reference entries — one per api[] item', () => {
    const record = renderApiReferenceEntries(manifest)
    // 8 core entries + 11 library-helper entries: form 4 (renderForm /
    // fillForm / submitForm / expectForm), ui 2, router 2, i18n 1, toast 1
    // (covers findToast/getToasts), query 1 (covers createTestQueryClient).
    expect(Object.keys(record).length).toBe(19)
    expect(Object.keys(record)).toContain('testing/render')
    expect(Object.keys(record)).toContain('testing/expectSignal')
    expect(Object.keys(record)).toContain('testing/expectNoReactiveLeak')
    expect(record['testing/render']!.notes).toContain('mount')
    // Library-helper subpath flagships.
    expect(Object.keys(record)).toContain('testing/renderForm')
    expect(Object.keys(record)).toContain('testing/withRouter')
    expect(Object.keys(record)).toContain('testing/withTheme')
    expect(Object.keys(record)).toContain('testing/withI18n')
    expect(Object.keys(record)).toContain('testing/expectToast')
    expect(Object.keys(record)).toContain('testing/withQueryClient')
    expect(record['testing/renderForm']!.notes).toContain('useForm')
    expect(record['testing/withRouter']!.notes).toContain('SETTLED')
  })
})

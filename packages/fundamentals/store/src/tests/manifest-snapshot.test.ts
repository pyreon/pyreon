import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — store snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/store](https://pyreon.dev/docs/reference/store): Global state management — Pinia-inspired composition stores returning StoreApi<T>. Stores are singletons by ID — the setup function runs once. Calling the returned hook multiple times returns the same StoreApi instance. Use \`resetStore(id)\` or \`resetAllStores()\` to force re-creation."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/store — State Management

      Composition-style global state management built on @pyreon/reactivity signals. Stores are singletons identified by string ID — the setup function runs once, returning signals (auto-tracked as state), computeds (pass-through), and functions (auto-wrapped as actions with onAction interception). The returned StoreApi provides batch patching, mutation subscription, action hooks, reset, and dispose. On the server every request gets its own store registry automatically (through @pyreon/runtime-server); setStoreRegistryProvider() installs a registry of your own for other contexts. Under @pyreon/server and @pyreon/zero each request's store state reaches the browser by itself, in string AND streamed rendering (after the shell, after each late Suspense boundary, at the end; only the top-level fields that changed, which the browser patches, so a late write never resets a field the visitor changed; an unserializable store is reported and left out; CSP nonce; never for a redirected or guard-refused page; \`ssr: false\` stores never): the server writes the page's \`__PYREON_TRANSFER__\` scripts from the registry a store access uses (your provider's included), and the store applies them itself when its module loads, then each later streamed script.

      \`\`\`typescript
      import { signal, computed } from '@pyreon/reactivity'
      import { defineStore, addStorePlugin, resetAllStores, defineSchemaStore } from '@pyreon/store'

      // Define a store — setup function runs once per store ID.
      // Signals → tracked state, functions → wrapped actions.
      const useCounter = defineStore('counter', () => {
        const count = signal(0)
        const double = computed(() => count() * 2)
        const increment = () => count.update(n => n + 1)
        return { count, double, increment }
      })

      // Use anywhere — singleton, no provider needed:
      const { store, patch, subscribe, onAction, reset, dispose } = useCounter()
      store.count()       // 0 — reactive signal read
      store.increment()   // wrapped action — triggers onAction listeners

      // Batch-update multiple signals:
      patch({ count: 42 })
      // Or functional form for complex updates:
      patch((state) => state.count.set(99))

      // Subscribe to mutations:
      const unsub = subscribe((mutation) => {
        console.log(mutation.type, mutation.events) // 'direct' | 'patch'
        console.log(mutation.state) // lazy snapshot, built on first read
      })

      // Action interception:
      onAction((ctx) => {
        console.log(\`\${ctx.name} called with\`, ctx.args)
        ctx.after((result) => console.log('Action returned', result))
        ctx.onError((err) => console.error('Action failed', err))
      })

      // Reset to initial values:
      reset()

      // Global plugin system:
      addStorePlugin((api) => {
        api.subscribe((mutation) => {
          console.log(\`[\${api.id}] \${mutation.type}\`)
        })
      })

      // SSR: each request gets its own store registry automatically.
      // A registry of your own (a test harness, another renderer):
      import { setStoreRegistryProvider } from '@pyreon/store'
      import { AsyncLocalStorage } from 'node:async_hooks'
      const als = new AsyncLocalStorage<Map<string, unknown>>()
      setStoreRegistryProvider(() => als.getStore()) // undefined: no scope of yours
      \`\`\`

      > **Singleton semantics**: Stores are singletons by ID — the setup function runs once. Calling the returned hook multiple times returns the same StoreApi instance. Use \`resetStore(id)\` or \`resetAllStores()\` to force re-creation.
      >
      > **SSR state isolation**: Automatic: with \`@pyreon/runtime-server\` (and so \`@pyreon/server\` / \`@pyreon/zero\`) every request gets its own store registry, with nothing to call. \`setStoreRegistryProvider()\` is only for a context of your own (a test harness, another renderer); where its provider returns \`undefined\`, the store uses the request registry, then the process default. Outside a request (a browser, a script) there is one process-wide map.
      >
      > **Action classification**: Only plain functions in the setup return become actions. Signals and computeds are classified by duck-typing (\`.set\` + \`.peek\` for signals, \`.dispose\` for computeds). Arrow functions assigned to variables are classified as actions.
      >
      > **Devtools**: Import \`@pyreon/store/devtools\` to introspect the live store registry (\`getRegisteredStores()\` / \`getStoreById(id)\` / \`onStoreChange(listener)\`). Tree-shakeable — zero cost unless imported.
      >
      > **Scope ownership**: setup() runs inside a store-OWNED effect scope: computeds/effects created there belong to the store (disposed by \`dispose()\`), NOT to the component that happened to create the store first — a component unmount can never freeze a singleton's computeds.
      >
      > **Persistence**: No persist middleware — return \`useStorage()\` (from \`@pyreon/storage\`) signals from setup. A StorageSignal IS a signal, so classification/patch/reset/subscribe/dehydrate all flow through it, with cross-tab sync free. You persist exactly the fields you wrap.
      >
      > **HMR / same-id redefinition**: Redefining a store id from a DIFFERENT setup function dev-warns once per id: the registered instance keeps the OLD setup (state preserved, edited actions/computeds silently inert) until \`resetStore(id)\` or a full reload.
      >
      > **Sign-out**: A store belongs to the signed-in user: \`resetScope('user')\` (from \`@pyreon/reactivity\`) sets its values back, disposes it and drops it, and the next \`useX()\` runs \`setup()\` again. A store kept in a variable stays the old, emptied one, and a write to it is dropped: call \`useX()\` where you use it. \`defineStore(id, setup, { perUser: false })\` keeps a store every user of the browser shares. Create the signals of a store inside \`setup()\`.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    // Enriched to MCP density (manifest-depth PR): defineStore,
    // defineStore + defineStore (schema mode) + SchemaStoreApi +
    // SchemaStoreConfig + SchemaStoreContext + DeepPartial +
    // StoreApi + addStorePlugin + setStoreRegistryProvider +
    // resetStore + resetAllStores + dehydrateStores + hydrateStores = 13,
    // plus StoreState + StoreActions = 15, plus the `signal` re-export
    // entry (documents signal/computed/effect/batch re-exports) = 16.
    expect(Object.keys(record).length).toBe(16)
    expect(record['store/defineStore']!.notes).toContain('singleton')
    expect(record['store/defineSchemaStore']).toBeDefined()
    expect(record['store/defineStore']!.mistakes?.split('\n').length).toBe(10)
    // The previously-missing StoreApi entry now resolves (no 404).
    expect(record['store/StoreApi']).toBeDefined()
    // Unknown patch keys now dev-warn (were a fully silent no-op).
    expect(record['store/StoreApi']!.mistakes).toContain('WARNS in dev')
    // Scope-ownership teardown is part of the dispose contract.
    expect(record['store/StoreApi']!.notes).toContain('effect scope')
    // SSR hydration handshake entries.
    expect(record['store/dehydrateStores']).toBeDefined()
    expect(record['store/hydrateStores']!.notes).toContain('boot-time one-shot')
    // Schema-mode entries
    expect(record['store/defineSchemaStore']!.notes).toContain('schema-validated store')
    expect(record['store/SchemaStoreApi']).toBeDefined()
    expect(record['store/SchemaStoreApi']!.notes).toContain('deepPatch')
    expect(record['store/SchemaStoreApi']!.notes).toContain('update')
    expect(record['store/SchemaStoreConfig']).toBeDefined()
    expect(record['store/SchemaStoreContext']).toBeDefined()
    expect(record['store/DeepPartial']).toBeDefined()
    expect(record['store/DeepPartial']!.notes).toContain('Recursive partial')
  })
})

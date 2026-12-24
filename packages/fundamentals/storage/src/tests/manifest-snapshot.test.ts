import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — storage snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/storage](https://pyreon.dev/docs/reference/storage): Reactive client-side storage — localStorage, sessionStorage, cookies, IndexedDB. Browser-backed hooks (\`useStorage\`, \`useSessionStorage\`, \`useIndexedDB\`) return the default value on the server. \`useCookie\` reads the Cookie header of the request being rendered (createHandler, zero, or \`runWithRequestContext(fn, { request })\`; a custom host can pass an accessor to \`setCookieSource()\`). The signal registry is isolated per request, so concurrent renders never share a cached signal, and a page that read a cookie is per-visitor (never ISR-stored or shared-cached)."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/storage — Reactive Storage

      Signal-backed persistence for Pyreon. Every stored value is a reactive signal that persists writes automatically to the underlying storage backend. \`useStorage\` (localStorage, cross-tab synced), \`useSessionStorage\`, \`useCookie\` (SSR-readable, configurable expiry), \`useIndexedDB\` (large data, debounced writes), and \`useMemoryStorage\` (ephemeral, SSR-safe). All hooks return \`StorageSignal<T>\` which extends \`Signal<T>\` with \`.remove()\`. Calling the same hook with the same key ANYWHERE returns the SAME signal, refcounted across every backend — so one consumer calling \`.remove()\` clears the stored value without orphaning the siblings still holding it; the entry is destroyed on the last release. \`createStorage(backend)\` enables custom synchronous backends (a key prefix, compression, the storage of a host app). SSR-safe — browser-API hooks return the default value on the server, and the signal registry is isolated PER REQUEST under \`@pyreon/runtime-server\`, so a cached \`useCookie\` / \`useMemoryStorage\` signal is never handed to the next visitor.

      \`\`\`typescript
      import { useStorage, useSessionStorage, useCookie, useIndexedDB, useMemoryStorage, createStorage } from '@pyreon/storage'

      // localStorage — persistent, cross-tab synced via storage events:
      const theme = useStorage('theme', 'light')
      theme()            // 'light' — reactive signal read
      theme.set('dark')  // updates signal + writes to localStorage
      theme.remove()     // removes from storage, resets to default

      // sessionStorage — per-tab, cleared on tab close:
      const filter = useSessionStorage('filter', { query: '', page: 1 })
      filter.set({ query: 'search', page: 2 })

      // Cookie — SSR-readable, configurable expiry:
      const locale = useCookie('locale', 'en', {
        maxAge: 365 * 86400,  // 1 year
        path: '/',
        sameSite: 'lax',
      })

      // IndexedDB — large data, debounced writes:
      const draft = useIndexedDB('article-draft', {
        title: '',
        body: '',
        tags: [] as string[],
      })

      // Memory storage — ephemeral, SSR-safe fallback:
      const temp = useMemoryStorage('temp-data', { count: 0 })

      // Custom backend — here a prefix for every key:
      const useAdminStorage = createStorage({
        get: (key) => localStorage.getItem(\`admin:\${key}\`),
        set: (key, value) => localStorage.setItem(\`admin:\${key}\`, value),
        remove: (key) => localStorage.removeItem(\`admin:\${key}\`),
      }, 'admin')
      const adminTheme = useAdminStorage('theme', 'light')
      \`\`\`

      > **SSR safety**: Browser-backed hooks (\`useStorage\`, \`useSessionStorage\`, \`useIndexedDB\`) return the default value on the server. \`useCookie\` reads the Cookie header of the request being rendered (createHandler, zero, or \`runWithRequestContext(fn, { request })\`; a custom host can pass an accessor to \`setCookieSource()\`). The signal registry is isolated per request, so concurrent renders never share a cached signal, and a page that read a cookie is per-visitor (never ISR-stored or shared-cached).
      >
      > **Cross-tab sync**: Only \`useStorage\` (localStorage) syncs across tabs via \`storage\` events. \`useSessionStorage\` is per-tab. Cookies and IndexedDB have no built-in cross-tab notification.
      >
      > **IndexedDB async init**: The IndexedDB hook initializes synchronously with the default value, then hydrates asynchronously. Components reading the value in their first render see the default — the value updates reactively once the IDB read completes. Init/read/write failures are routed to \`onError\`.
      >
      > **Versioned migration**: Set \`version\` to store values inside a small JSON envelope carrying the schema version; a later load with a HIGHER \`version\` runs \`migrate(oldValue, fromVersion)\` to transform the old shape. A legacy value written before versioning (no envelope) is treated as version \`0\`. Migration is applied on read AND on cross-tab sync (the entry's options travel with it), so a tab holding the old shape upgrades when a newer tab writes.
      >
      > **Sign-out**: A stored value belongs to the signed-in user: \`resetScope('user')\` (from \`@pyreon/reactivity\`) deletes it from its backend and sets the signal back to the default, also when no component on the page uses the key. To find such keys the package keeps a note per key (\`pyreon:user-data:…\`) in web storage. Pass \`{ perUser: false }\` for what every user of the browser shares: \`useStorage('theme', 'light', { perUser: false })\`. A signal made in a component or a store ends with its user, and a late write to it is dropped; one kept at module level goes on for the next user, back at its default (give a request whose answer you write to it \`resetSignal()\`). When web storage has no room for the note, the value is not stored and \`onError\` gets the error. A cookie the server sets as HttpOnly is the server's to delete.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    // 9 entries: useStorage, useCookie, useSessionStorage, useMemoryStorage,
    // useIndexedDB, setCookieSource, createStorage, removeStorage, clearStorage
    expect(Object.keys(record).length).toBe(9)
    expect(record['storage/useStorage']!.notes).toContain('localStorage')
    expect(record['storage/useStorage']!.mistakes?.split('\n').length).toBe(6)
    // The imperative clear/remove helpers are now documented.
    expect(record['storage/clearStorage']!.notes).toContain('MANAGED')
    expect(record['storage/removeStorage']!.notes).toContain('RESET')
  })
})

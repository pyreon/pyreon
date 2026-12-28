import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — url-state snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/url-state](https://pyreon.dev/docs/reference/url-state): the parameters of the address as writable signals: from a route \`search\` schema, or from a default; one tick, one history entry. The default decides the type: \`useUrlState("page", 1)\` reads \`?page=2\` as the number 2, \`useUrlState("page", "1")\` as text."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/url-state — URL State

      URL cells: a parameter of the address as a writable \`Signal\`. \`useUrlState(search)\` gives one cell per key of a route's \`search\` (\`defineSearch\` makes it from any synchronous Standard Schema, or a function), so the loader and the form read the address by the same rules; \`useUrlState("page", 1)\` and \`useUrlState({ page: 1, q: "" })\` take the type from a default. A cell fits wherever a signal fits: a form control, a query key, \`controlled()\` of @pyreon/table. All writes of one tick are one navigation and one history entry, \`resets: "page"\` takes the page number out with every filter change, and back and forward restore every cell. The router of the app is found without setup, also on the server, where a cell shows what the address of the request says. A value from the address that does not fit is the default.

      \`\`\`typescript
      import { defineSearch } from '@pyreon/router'
      import { useUrlState } from '@pyreon/url-state'
      import { s } from '@pyreon/validate'

      // The \`search\` of a route: the loader and the cells read the address by one rule.
      // Without a router take \`defineSearch\` from '@pyreon/url-state'.
      export const search = defineSearch(
        s.object({
          q: s.string().default(''),
          status: s.enum(['open', 'paid']).optional(),
          page: s.coerce.number().int().min(1).default(1),
        }),
      )

      const { q, status, page } = useUrlState(search, { resets: 'page' })
      q()                // string, reactive
      q.set('hello')     // ?q=hello, and the page number is gone: a filter starts at page 1
      status.set('open') // same tick: still ONE navigation and one history entry
      page.set(2)        // ?q=hello&status=open&page=2
      page.reset()       // back to the default, out of the address

      // Without a schema the type comes from the default
      const view = useUrlState('view', 'list')
      const filters = useUrlState({ min: 0, desc: false })
      filters.min.set(10) // ?min=10

      // Arrays: comma-separated, or one parameter per element
      const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
      tags.set(['typescript', 'pyreon'])  // ?tags=typescript&tags=pyreon

      // A change Back undoes, and a text field that does not write on every key
      const sort = useUrlState('sort', 'date', { replace: false })
      const term = useUrlState('term', '', { debounceMs: 300 })

      // A cell is a Signal: it goes where a signal goes
      const list = useQuery(() => ({ queryKey: ['orders', q(), page()], queryFn: () => load(q(), page()) }))
      <input value={q()} onInput={(e) => q.set(e.currentTarget.value)} />
      \`\`\`

      > **Note**: The default decides the type: \`useUrlState("page", 1)\` reads \`?page=2\` as the number 2, \`useUrlState("page", "1")\` as text.
      >
      > **History**: A write replaces the current history entry, so typing into a filter does not fill the back button. \`{ replace: false }\` makes an entry. Writes of one tick are one entry, and it is a new one when any of the cells asked for it.
      >
      > **Server**: A cell reads the address of the request through the router that renders it: \`?page=3\` is page 3 in the first HTML. Nothing is kept between requests, and \`set()\` during a server render changes only that render. Without a router a cell shows its default on the server, and so does one made in a module, which belongs to no request: a write to it is ignored there.
      >
      > **Router**: Nothing to connect. A cell made in a component uses the router above it; one made in a module uses the active router. A write is a navigation of that router: guards and blockers can refuse it, and then the cell shows the address again.
      >
      > **Several cells of one parameter**: Cells of the same parameter anywhere on the page show the same value in the same tick, before the address has changed. \`onChange\` runs for a change that came from outside the cell: another cell, a link, back or forward.
      >
      > **Input of a stranger**: Anyone can write an address. A value over 8192 characters is refused before it is parsed, JSON deeper than 32 levels or with the key \`__proto__\`, \`constructor\` or \`prototype\` is refused, and refused means the default. Text is still text: escape it where you build HTML, a query or a path from it.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    expect(Object.keys(record).length).toBe(2)
  })
})

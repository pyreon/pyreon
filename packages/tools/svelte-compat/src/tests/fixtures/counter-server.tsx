/** @jsxImportSource @pyreon/svelte-compat */
/** A counter that writes the title of the page, rendered by a server. Run by `server-process.test.ts`. */
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { afterUpdate, onMount, writable } from '../../index'

const count = writable(0)

function Counter() {
  let value = 0
  count.subscribe((v) => {
    value = v
  })
  onMount(() => {
    document.title = 'mounted'
  })
  afterUpdate(() => {
    document.title = `Count: ${value}`
  })

  return <p>Count: {value}</p>
}

const page = await renderToString(<Counter />)

for await (const _chunk of renderToStream(<Counter />)) {
  // Read to the end.
}

// Long enough for an effect that was put into a microtask to run.
await new Promise((resolve) => setTimeout(resolve, 20))
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ document: typeof document, page }))

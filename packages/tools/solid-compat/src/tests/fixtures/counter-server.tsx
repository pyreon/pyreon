/** @jsxImportSource @pyreon/solid-compat */
/** A counter that writes the title of the page, rendered by a server. Run by `server-process.test.ts`. */
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { createEffect, createSignal, onMount } from '../../index'

function Counter() {
  const [count] = createSignal(0)
  onMount(() => {
    document.title = 'mounted'
  })
  createEffect(() => {
    document.title = `Count: ${count()}`
  })

  return <p>Count: {count()}</p>
}

const page = await renderToString(<Counter />)

for await (const _chunk of renderToStream(<Counter />)) {
  // Read to the end.
}

// Long enough for an effect that was put into a microtask to run.
await new Promise((resolve) => setTimeout(resolve, 20))
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ document: typeof document, page }))

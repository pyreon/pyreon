/** @jsxImportSource @pyreon/vue-compat */
/** A counter that writes the title of the page, rendered by a server. Run by `server-process.test.ts`. */
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { defineComponent, onMounted, ref, watchPostEffect } from '../../index'

const Counter = defineComponent({
  setup() {
    const count = ref(0)
    onMounted(() => {
      document.title = 'mounted'
    })
    watchPostEffect(() => {
      document.title = `Count: ${count.value}`
    })

    return () => <p>Count: {count.value}</p>
  },
})

const page = await renderToString(<Counter />)

for await (const _chunk of renderToStream(<Counter />)) {
  // Read to the end.
}

// Long enough for an effect that was put into a microtask to run.
await new Promise((resolve) => setTimeout(resolve, 20))
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ document: typeof document, page }))

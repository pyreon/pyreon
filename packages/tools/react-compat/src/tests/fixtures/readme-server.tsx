/** @jsxImportSource @pyreon/react-compat */
/** The README's `Counter`, rendered by a server. Run by `server-process.test.ts`. */
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { useEffect, useState } from '../../index'

function Counter() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    document.title = `Count: ${count}`
  }, [count])

  return (
    <div>
      <p>Count: {count}</p>
      <button onClick={() => setCount((c) => c + 1)}>+1</button>
    </div>
  )
}

const page = await renderToString(<Counter />)

for await (const _chunk of renderToStream(<Counter />)) {
  // Read to the end.
}

// Long enough for an effect that was put into a microtask to run.
await new Promise((resolve) => setTimeout(resolve, 20))
// oxlint-disable-next-line no-console
console.log(JSON.stringify({ document: typeof document, page }))

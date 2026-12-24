import React from 'preact/compat'
import { create } from 'zustand'
import Demo from './Demo'

interface Counter {
  count: number
  increment: () => void
}

// zustand imports `react`; the alias in vite.config.ts sends that to the Preact layer.
const useCounter = create<Counter>((set) => ({
  count: 0,
  increment: () => set((state) => ({ count: state.count + 1 })),
}))

function CounterValue() {
  const count = useCounter((state) => state.count)
  return <strong id="zustand-count">{count}</strong>
}

export default function ReactLibraryDemo() {
  const [clicks, setClicks] = React.useState(0)
  const increment = useCounter((state) => state.increment)

  return (
    <Demo
      title="React Library"
      apis="preact/compat, zustand"
      code={`import React from "preact/compat";
import { create } from "zustand";

const [clicks, setClicks] = React.useState(0);

// vite.config.ts
resolve: { alias: { react: "@pyreon/preact-compat/compat" } }`}
    >
      <p>
        zustand: <CounterValue /> | React.useState: <strong id="default-import">{clicks}</strong>
      </p>
      <div class="row">
        <button type="button" onClick={increment}>
          Add to zustand
        </button>
        <button type="button" onClick={() => setClicks((n) => n + 1)}>
          Add to React.useState
        </button>
      </div>
    </Demo>
  )
}

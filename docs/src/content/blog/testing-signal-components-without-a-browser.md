---
title: "How to test signal-based components without a browser, and when you need one"
description: "Test signal logic in plain Node, components in a DOM emulator, server output with renderToString, and use real Chromium for layout, pointers and hydration."
date: 2026-12-29
slug: testing-signal-components-without-a-browser
tags: [testing, javascript, vitest, webdev]
cover: /blog/covers/testing-signal-components-without-a-browser.png
---

Most tests of a signal-based UI do not need a browser. State and derived values are plain functions you can test in Node with no DOM at all. Components render fine in a DOM emulator such as happy-dom or jsdom, where you can assert what they render and how it changes when a signal changes. You need a **real browser** for what an emulator does not model: layout and computed styles, pointer sequences, observers and animation timing, and real hydration.

This guide splits a test suite into those layers, shows a working test for each, and ends with a table for deciding where a new test belongs. The examples use Vitest and Pyreon's `@pyreon/testing`, which wraps the same `@testing-library/dom` used by the React, Vue, Solid and Svelte testing libraries, so the queries are the ones you already know.

## Layer 1: test the logic with no DOM at all

In a signals framework, state lives outside the component tree: a `signal` is a value with subscribers, and a `computed` is a function of other signals. Nothing about them needs a document, so the most precise tests skip rendering entirely. They run in any test environment, plain Node included.

```ts
// cart.ts
import { computed, signal } from '@pyreon/reactivity'

export interface Line { id: string; price: number; qty: number }

export function createCart() {
  const lines = signal<Line[]>([])
  const total = computed(() => lines().reduce((sum, l) => sum + l.price * l.qty, 0))
  const add = (line: Line) => lines.update((xs) => [...xs, line])
  return { lines, total, add }
}
```

```ts
// cart.test.ts
import { effect, signal } from '@pyreon/reactivity'
import { expectEffect } from '@pyreon/testing'
import { expect, test } from 'vitest'
import { createCart } from './cart'

test('total follows the lines', () => {
  const cart = createCart()
  cart.add({ id: 'mug', price: 12, qty: 2 })
  expect(cart.total()).toBe(24)
})

test('an unrelated signal does not re-run the total display', () => {
  const cart = createCart()
  const theme = signal('light')
  const shown: number[] = []
  const display = effect(() => {
    shown.push(cart.total())
  })
  expectEffect(display).toReRunWhen(() => cart.add({ id: 'cup', price: 5, qty: 1 }))
  expectEffect(display).notToReRunWhen(() => theme.set('dark'))
})
```

The second test is one a re-render framework cannot write: it asserts that a write to `theme` does **not** reach the code that shows the total. `expectEffect` and `expectSignal` read Pyreon's reactive graph, so they need a development or test build; under a production build they throw instead of passing silently.

## Layer 2: render components in a DOM emulator

For components, point Vitest at happy-dom and compile with the same Vite plugin your app uses, so tests run the real compiler output:

```ts
// vitest.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [pyreon()],
  test: {
    environment: 'happy-dom',
    setupFiles: ['@pyreon/testing/vitest'], // cleanup after each test + jest-dom matchers
    exclude: ['**/node_modules/**', '**/*.browser.test.tsx'],
  },
})
```

Install `@pyreon/testing`, `@testing-library/jest-dom`, `vitest` and `happy-dom` as dev dependencies. Keep the setup file: without cleanup between tests, every test's tree stays in `document.body`, and the symptom is a confusing "Found multiple elements" error in a test that renders only one. Then render, query by what the user sees, change state, and assert again:

```tsx
// CartSummary.test.tsx
import { render, screen } from '@pyreon/testing'
import { expect, test } from 'vitest'
import { createCart } from './cart'

function CartSummary(props: { cart: ReturnType<typeof createCart> }) {
  return <p>Total: {props.cart.total()}</p>
}

test('the summary updates when a line is added', async () => {
  const cart = createCart()
  render(<CartSummary cart={cart} />)
  expect(screen.getByText('Total: 0')).toBeInTheDocument()

  cart.add({ id: 'mug', price: 12, qty: 2 })
  expect(await screen.findByText('Total: 24')).toBeInTheDocument()
})
```

### What is different from testing React components?

Three things change, all for the better in tests:

- **No `act()` wrapper.** There is no render cycle to flush. Write the signal, then assert with a `findBy…` query or `waitFor`, which also covers work that is asynchronous in your own code (a fetch, a timer). Pyreon's own tests do the same.
- **Components run once.** There is no re-render to count or provoke. To test that a component reacts, change the signal or prop it reads, as above.
- **Hooks run once too.** `renderHook` from `@pyreon/testing` calls your hook a single time; its `rerender(value)` updates a reactive props signal, so the hook's `computed` values update while the hook itself is not called again.

Pyreon also ships helpers that remove provider setup for its libraries: `@pyreon/testing/router` renders with routes and loaders already settled, `/form` fills forms by label, `/store` resets store singletons between tests, `/query` gives each test a fresh query client.

## Layer 3: test the server render in Node

Code that runs on a server must also be tested where `window` does not exist. In a DOM emulator, `window` is always defined, so a server-only branch never runs there. Give those tests their own file with Vitest's per-file environment comment:

```tsx
// Greeting.server.test.tsx
// @vitest-environment node
import { renderToString } from '@pyreon/runtime-server'
import { expect, test } from 'vitest'
import { Greeting } from './Greeting'

test('renders on the server without touching localStorage', async () => {
  const html = await renderToString(<Greeting />)
  expect(html).toContain('Sign in')
})
```

`Greeting` here is the component from [How to find and fix a hydration mismatch](https://pyreon.dev/blog/how-to-fix-a-hydration-mismatch): it renders "Sign in" on the server and reads `localStorage` only in `onMount`, which never runs during a server render. The test pins down exactly what the server sends. It has to run in the `node` environment: under happy-dom, `isClient` is true and the browser branch runs instead.

## When do you need a real browser?

A DOM emulator is a partial DOM in Node. Pyreon's own testing rules list what it does not model, and the list holds for any framework:

- layout, scroll positions and computed styles, including CSS shorthand resets;
- `IntersectionObserver`, `ResizeObserver` and `requestAnimationFrame` timing;
- pointer and touch sequences;
- SVG namespaces;
- workers and real network;
- real hydration: the browser's HTML parser turning server HTML into a DOM, then the client adopting it.

The rule of thumb from Pyreon's testing rules: an emulator tells you a component renders *some* DOM; a real browser tells you it renders the *right* DOM. Pyreon's docs also put event-driven interaction tests (`fireEvent`) in a real browser, because Pyreon delegates events to the mount container and the kit verifies that path end to end in Chromium.

Vitest's browser mode runs the same test files in real Chromium through Playwright. Keep those tests in `*.browser.test.tsx` files with their own config:

```ts
// vitest.browser.config.ts
import pyreon from '@pyreon/vite-plugin'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [pyreon()],
  test: {
    include: ['src/**/*.browser.test.tsx'],
    setupFiles: ['@pyreon/testing/vitest'],
    browser: { enabled: true, headless: true, provider: playwright(), instances: [{ browser: 'chromium' }] },
  },
})
```

```tsx
// Counter.browser.test.tsx
import { signal } from '@pyreon/reactivity'
import { fireEvent, render, screen, waitFor } from '@pyreon/testing'
import { expect, test } from 'vitest'

function Counter() {
  const count = signal(0)
  return (
    <button type="button" onClick={() => count.update((n) => n + 1)}>
      Clicked {count()} times
    </button>
  )
}

test('a click updates the label', async () => {
  render(<Counter />)
  const button = screen.getByRole('button')
  fireEvent.click(button)
  await waitFor(() => expect(button).toHaveTextContent('Clicked 1 times'))
})
```

Run it with `vitest run --config vitest.browser.config.ts`. The test body is the same API as in happy-dom; only the environment changed. For whole pages, routing across documents and server-rendered hydration, an end-to-end runner such as Playwright against a built app is the last layer.

## Where does this test belong?

| What you are testing | Where |
| --- | --- |
| a `computed`, a store, a parser, a formatter | Node, no DOM |
| "this effect does not re-run on that write" | Node, `expectEffect` |
| what a component renders for a given state | DOM emulator |
| a component updating after a signal or prop changes | DOM emulator |
| a server-only branch, `renderToString` output | Node environment file |
| clicks, typing, focus, pointer drags | real browser |
| sizes, positions, scroll, computed CSS | real browser |
| hydration of server HTML | real browser or end-to-end |

One more habit worth copying: for a bug fix, revert the fix, run the new test and watch it fail with the expected error, then restore the fix and watch it pass. A regression test that passes against the broken code proves nothing.

## Read more

- [Testing Pyreon apps: render, matchers, library helpers, environment parity](https://pyreon.dev/docs/guides/testing)
- [`@pyreon/testing` API reference](https://pyreon.dev/docs/reference/testing)
- Why there is no re-render to test: [Components run once](https://pyreon.dev/blog/components-run-once)

Start a project and add the first test today: `npm create @pyreon/zero@latest`.

---
title: "SSR-safe hooks"
summary: "Guard browser globals with typeof or bucket browser-only work into onMount."
seeAlso: [dev-warnings, event-listeners]
---

## The pattern

Any hook or helper that touches `window`, `document`, `navigator`, `IntersectionObserver`, `ResizeObserver`, or `matchMedia` must run safely on the server where those globals don't exist.

Two equivalent approaches — pick per case:

### 1. Bucket browser-only work into `onMount`

Preferred when the browser API is a subscription (listener, observer, timer):

```tsx
// @check
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function useWindowWidth() {
  const width = signal(0)
  onMount(() => {
    width.set(window.innerWidth)
    const onResize = () => width.set(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  })
  return width
}
```

`onMount` only runs on the client, so `window` access inside is always safe. Return a cleanup function directly from `onMount` — don't pair it with a separate `onUnmount` call.

### 2. Early-return on `isServer`

Preferred when the helper is synchronous and returns a value:

```ts
import { isServer } from '@pyreon/reactivity'

export function getViewportSize() {
  if (isServer) return { width: 0, height: 0 }
  return { width: window.innerWidth, height: window.innerHeight }
}
```

`isServer` / `isClient` from `@pyreon/reactivity` are the one source of truth for the environment: they test for a DOM (`typeof document`), which stays right where a server polyfills `window`. The `pyreon/no-window-in-ssr` rule recognises `if (isServer) return …` at the head of a function as a guard for the whole body, so the `window.X` reads after it are accepted. A hand-written `typeof window === 'undefined'` check works too, but `pyreon/prefer-isserver` warns on it and auto-fixes it to `isServer`.

## Why

Pyreon ships with SSR (`@pyreon/runtime-server`) as a first-class rendering target. Hooks that assume browser-only context will crash the SSR render and bring down the entire page.

`@pyreon/hooks` does this work once for every common case (`useEventListener`, `useElementSize`, `useIntersection`, `useMediaQuery`, `useOnline`, etc.) — reach for the hook before writing your own guard logic.

## Anti-pattern

```tsx
// BROKEN — fires at setup, crashes on SSR
export function useWindowWidth() {
  const width = signal(window.innerWidth)  // ReferenceError: window is not defined
  window.addEventListener('resize', () => width.set(window.innerWidth))
  return width
}
```

```tsx
// ALSO BROKEN — wraps the hook call, skips registration on SSR client-shell
function Component() {
  if (isClient) {
    const size = useWindowWidth()  // mount-order violation in the SSR shell
  }
  // …
}
```

Hooks are cheap on SSR — they return sensible defaults (0, null, false) so the client hydration picks up listeners after mount. Don't gate the hook call itself.

## Related

- Detector: `raw-add-event-listener` / `raw-remove-event-listener` — the MCP `validate` tool flags raw DOM-listener registrations that should use `useEventListener`
- Reference: `@pyreon/hooks` — 65 hooks
- Anti-pattern: "Browser-only helpers called from event handlers without an explicit SSR guard"

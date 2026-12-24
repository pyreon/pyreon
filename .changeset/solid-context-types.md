---
'@pyreon/solid-compat': minor
---

`<Ctx.Provider value={…}>` has the types of Solid: it is an element, `value` is checked, and `createContext<T>()` without a default is a `Context<T | undefined>`. TypeScript refused the provider in JSX. A provider with `value={undefined}` gives the default. The types `Context` and `ContextProviderComponent` are exported.

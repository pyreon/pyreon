---
'@pyreon/react-compat': minor
'@pyreon/solid-compat': minor
'@pyreon/preact-compat': patch
---

TypeScript accepts `<Context.Provider value={value}>` in the React and Solid layers, and checks `value` against the type of the context.

In the Solid layer, a context without a default now has the type it has in Solid: `createContext<User>()` is a context of `User | undefined`. Its `Provider` takes `undefined`, and `useContext` returns `User | undefined`, because there is no value where no `Provider` is above. Code that used the value directly needs a check, for example `useContext(UserContext)?.name`. A default that can be `undefined` needs it in the type: `createContext<T | undefined>(value)`.

Two things no longer compile in the React and Solid layers. A function with a parameter of type `CompatContext<unknown>` or `SolidContext<unknown>` does not take every context any more; make it generic: `<T>(context: CompatContext<T>)`. And a direct call `Theme.Provider(props)` needs props with a `value`, not a `Record<string, unknown>`.

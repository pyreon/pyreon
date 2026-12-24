---
"@pyreon/svelte-compat": minor
---

`createContext()` of Svelte 5.40: `const [get, set, has] = createContext<User>()` is one typed context without a key. `get()` throws when no component set it here or above.

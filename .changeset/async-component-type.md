---
'@pyreon/core': patch
---

TypeScript accepts an async Pyreon component as a JSX tag: `async function Page() { … }` and `<Page />`. In an app that uses a compat layer (`@pyreon/react-compat` and the others), an async component renders on the server only.

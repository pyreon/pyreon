---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
'@pyreon/runtime-dom': patch
---

A context is its own provider, as in React 19 and Preact: `<Theme value="dark">` is the same as `<Theme.Provider value="dark">`. It showed nothing.

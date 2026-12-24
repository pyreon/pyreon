---
'@pyreon/core': patch
---

TypeScript accepts `<Fragment key={id}>`. `Fragment` is still a symbol at runtime and fits everywhere a symbol did; its type now also says that it takes `key` and `children`.

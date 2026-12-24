---
'@pyreon/zero': patch
---

TypeScript knows the types of `?optimize`, `?component`, `?raw` and `?font` imports when a `.d.ts` file of the app has the line `/// <reference types="@pyreon/zero/image-types" />` or `/// <reference types="@pyreon/zero/font-types" />`. An import with overrides, such as `?font&family=Serif`, needs its own `declare module` block; the comment in `font-types.d.ts` shows it.

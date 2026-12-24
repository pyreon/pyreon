---
'@pyreon/zero': patch
---

A route that exports `og` needs `sharp` as a dependency, not as a dev dependency: the running server draws the image of an SSR or ISR route. The error message, the README and the docs say `bun add sharp` now.

---
'@pyreon/typescript': patch
---

The `typescript` peer range is `>=5.9.0`, without an upper limit, so npm installs the presets beside TypeScript 7. The `app` preset and the published types of the packages typecheck the same on 7.1 as on 6.0.

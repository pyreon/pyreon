---
"@pyreon/zero": minor
---

`import display from './display-bold.woff2?font'` gives the descriptor (`family`, `src`, `weight`, `style`, `display`, `type`, `fontFace`), and its `@font-face` rule is part of the app's CSS, in the build and in dev. Every address starts with the app's `base`, also with a CDN or `./` as the base. The font file is always written as a file, and a font in the `public` folder keeps its address (`import inter from '/fonts/inter-400.woff2?font'`). Two imports of one file with different overrides give two rules.

`usePreloadFont` takes the descriptor: `usePreloadFont(display)` uses its address and its type.

Upgrade: manual — Code that reads the import itself as an address (`url(${display})`) has to read `display.src`: as text, the descriptor is the name of the font family. A `@font-face` rule that the app wrote for this file can go.

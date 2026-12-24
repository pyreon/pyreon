---
'@pyreon/styler': patch
---

`styled(Base)` overrides `Base` on a server-rendered page too. The client writes the rule of a static component when it is defined, so `Base` comes first and the component that restyles it wins. The server wrote the rules in the order of the renders, the outer component first, and `Base` won: the page showed the wrong style until hydration, and without a `layer` also after it.

A request now sends the static components in the order they are defined, then the dynamic ones in the order they render. This holds for `sheet.getStyleTag()`, `sheet.getStyles()` and each part of a stream.

A `createGlobalStyle` that depends on the theme or on its props counts as dynamic here, so its rules now come after those of the static components. If both set the same property on an element with the same specificity, the global style wins on the server page, as it already did on the client.

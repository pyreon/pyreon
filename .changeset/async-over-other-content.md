---
"@pyreon/runtime-dom": patch
---

An `async` component is hydrated also where the server rendered something else, `{isOn() ? <Later /> : <b>light</b>}`, or HTML without the comments around it. The server's content stays, not connected, until the component has loaded. Then hydration compares the two as anywhere else: what fits stays, the rest is corrected and reported. Before, the server's content stayed for good.

An element of a compiled template that stands behind a component whose `async` content only the server had keeps its server element.

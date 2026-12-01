---
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
'@pyreon/compiler': patch
---

Devtools now links attribute, class, style and DOM-property bindings, and text that reads more than one signal, to the signals they read (#4446). `nodesForElement(el)` used to see only text bound directly to one signal; it now returns the sources of every binding that writes `el` or a node inside it, each as `{ id, name, kind, binding, key?, node }` (`binding` is what it writes: `text`, `attr`, `class`, `style`, `prop`, `child`, `list`; `key` the attribute or property). The inspector and the reactive overlay's picker show them with the binding (`busy → prop disabled`).

The link is recorded at bind time, in development only. A binding's first run already reports the node each DOM setter writes; the binding's registration now links that node to its graph id, and its sources are its edges in the reactive graph. A compiled `_bind` that writes several elements keeps, per element, the reads made for that element's write. Nothing is recorded in a production build.

Compiled output changes so that every binding writes through a sink the runtime can see: a DOM property bound directly to a signal (`disabled={busy}`, `checked={done()}`) writes through `_setProp`, the sink the tracked tier already used, instead of a raw `el.disabled = v`; formatted single-signal text (`{price().toFixed(2)}`) and a selector ternary in a text position write through the new `_setText` (the same `.data` assignment). A test harness that evaluates compiled output with hand-passed helpers needs `_setProp` and `_setText` in its helper list.

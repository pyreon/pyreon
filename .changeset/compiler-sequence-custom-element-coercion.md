---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

compiler: a parenthesised sequence expression keeps its parentheses in every compiled sink, in both backends. `data-s={(a, b)}` compiled to `_setAttr(el, "data-s", a, b)`, which set `a` and dropped `b`; JS gives `b` (#5215).

compiler: `String(…)`, `Number(…)` and `Boolean(…)` count as pure coercions only when the file never rebinds the name. A file-local `String` that returns an accessor was set once and never updated; it is now bound live, as through `h()` (#5217).

runtime-dom: a custom element's attribute in a compiled template follows the `h()` rule. An expression value is set as a property (an object is passed as itself, not `"[object Object]"`); `data-*` and `aria-*` stay attributes (#5216).

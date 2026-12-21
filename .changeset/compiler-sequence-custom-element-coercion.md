---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

compiler: a parenthesised sequence expression keeps its parentheses in every compiled sink, in both backends. `data-s={(a, b)}` compiled to `_setAttr(el, "data-s", a, b)`, which set `a` and dropped `b`; JS gives `b` (#5215).

compiler: `String(…)`, `Number(…)` and `Boolean(…)` count as pure coercions only when the file never rebinds the name. A file-local `String` that returns an accessor was set once and never updated; it is now bound live, as through `h()` (#5217).

runtime-dom: a custom element gets one property-or-attribute rule on both paths, compiled and `h()`. A property when the value is an object or function, or when the element has a real property of that name (on its prototype, or an own property its class made, such as a class field; Pyreon deletes only an own property it created itself); otherwise an attribute (removed for null/undefined/false), so an element that reads `observedAttributes` sees it; hyphenated names are always attributes, and so is `tabindex` (the property is `tabIndex`). Behaviour change on the `h()` path: it used to set every non-`data-`/`aria-` prop on a hyphenated tag as a JS property, so an attribute-only element never saw `count={1}` or `tabindex={1}`; those are now attributes. That includes an element defined after mount with a property-only API: until it is defined, a primitive goes to the attribute (main's h() set a property), and its properties take over from the first update after `customElements.define`. The compiled path used to stringify an object into an attribute; it now sets the property (#5216).

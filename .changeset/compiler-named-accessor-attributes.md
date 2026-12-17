---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

A function held in a name and passed as an attribute, `class`, `style` or `dangerouslySetInnerHTML` now stays live in a compiled template, as it does on the `h()` path. `title={f}` with `const f = () => size()` was set once and never updated; `class={props.cls}` with a function-valued prop wrote `class=""`, and a function `style` or `dangerouslySetInnerHTML` was dropped.

In static position the compiler now emits `_setAttrStatic`, `_setClassStatic` or `_setHtmlStatic` (new `@pyreon/runtime-dom` exports) for any value that may be a function, and `_setStyleOnce` binds a function value. These bind a function live and set any other value once. Values that can never be functions (literals, templates, object and array literals, unary and binary operations, pure calls, and conditionals of these) keep the plain setters. `_setClass`, `_setStyle` and `_setHtml` now call a function value instead of treating it as data. Event handlers, `ref` and component props are unchanged.

The live binding a static-position setter starts is owned by its TEMPLATE: the setter returns its disposer and the compiled template's cleanup runs it, like a reactive binding's. Before, such a binding registered with the surrounding component scope, which a `{() => cond() ? <p …/> : …}` arm or a `{() => list().map(…)}` re-run does not have, so every re-run left a binding running on a detached node, and all of them kept running after unmount. This also fixes the same leak in `_setPropStatic` (`checked={isOn}`), `_setChild` and `_setChildAt` (`{label}` as a child, a VNode child, `a{f}b`), which leaked on earlier versions too. A static value that can never be a function or mount anything keeps a plain statement and adds nothing to the cleanup.

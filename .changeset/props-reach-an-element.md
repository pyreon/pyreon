---
"@pyreon/elements": patch
"@pyreon/runtime-server": patch
"@pyreon/ui-core": minor
---

`Util`, `Overlay` and `render()` give their props to a child that is an element: `<Util className="hot"><b class="own">x</b></Util>` shows `<b class="own hot">`. Before, only a component got them, and an element lost them without a word. An `Overlay` with `trigger={<button>Open</button>}` now opens, stands beside its trigger and says to a screen reader whether it is open.

What the element sets itself stays: the classes are joined, the styles are merged with its own value on top, an attribute of its own is not replaced, and both refs and both handlers of an event are called, its own first. It is the same on the server and after hydration.

`itemProps` of `List` and `Iterator` do not reach a child that is written out, such as `<List itemProps={…}><li>…</li></List>`. Development builds now say so, and how it works: `data` with a `component`.

`@pyreon/ui-core` has `@pyreon/runtime-dom` as a peer dependency, as `@pyreon/kinetic` has it. An app that shows a page has it already.

Upgrade: none

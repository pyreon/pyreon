---
'@pyreon/styler': patch
'@pyreon/elements': patch
'@pyreon/ui-core': patch
---

A component keeps its current style when the class from the caller changes (#5430). After a change of its state, layout props or theme, the next change of a live `class` brought back the first generated class. The same happened when a styled component adds a live class of its own to `props.class`.

A component given to `styled()` also follows a changed generated class when it uses its `ref` for something else, puts it on another element, or drops it. The same holds for a component in the `tag` prop of an Element, and for one wrapped with `.compose()`.

The generated class keeps its place after such a change, behind that of the component inside and in front of the caller's class, as in the first render and in the HTML from the server. Classes that other code added to the element stay too.

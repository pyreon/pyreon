---
"@pyreon/runtime-dom": patch
---

A component keeps its state when it stands inside an element of a `.map()` row or of an accessor. `{ids.map(() => <div><Counter>{(c) => …}</Counter></div>)}` followed every signal that `Counter` read once in its setup, ran again on each change and built the row anew. An `<Overlay>` in such a row never showed its layer. What a component reads in its setup, and what a ref reads, is no longer followed by the accessor or the effect around it, on mount and in `hydrateRoot`.

A page that was only up to date because of this fault shows its first value now: `const Price = (props) => { let p = props.value; … }` reads the prop once, as everywhere else. Read `props.value` in the JSX instead.

Upgrade: none

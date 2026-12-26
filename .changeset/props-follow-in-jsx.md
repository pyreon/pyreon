---
'@pyreon/compiler': minor
'@pyreon/reactivity': patch
---

Every way to read a prop in JSX follows the prop, with both compiler backends. A value that stood still until now follows its prop or signal, so after this update a page can change in places where it kept its first value.

Upgrade: manual — Look for a `const` from the props that a function in JSX reads, such as a row callback. It follows the prop now. To keep a first value on purpose, read the prop into a `let`. Where a call is spread on a component and gets a bare signal (`{...toProps(count)}`), pass `() => count()` if the result has to follow.

- **Keys, types and other names:** `{props['data-id']}`, `{props[key]}`, `{(props as CardProps).title}` and `{props!.title}` follow like `{props.title}`, and so does a `const` made of one of them. `const p = props`, the result of `mergeProps` and `splitProps(…)[0]` are live props too.
- **A component inside a call:** `defineComponent((props) => …)`, `const Card = withFrame((props) => …)` and `export default withFrame((props) => …)` are compiled like any other component, so `{props.title}` is live and a bare signal (`{count}`) is read. That includes a call that is spread on a component: `<Child {...toProps(count)} />` hands over the value of `count`, read once, where it handed over the signal itself. Write `toProps(() => count())` for something that follows. To keep the first value of a prop on purpose, read it into a `let`.
- **Handlers:** `onClick={props.onSave}`, `onClick={on() ? save : undefined}` and `onClick={props.canSave && save}` are read when the event fires, and none means that nothing happens. A component gets such a handler as a live prop. A handler that a call makes is still made once, so `onClick={debounce(save)}` keeps its one debounced function.
- **A `const` from the props** also follows inside a function (`{items.filter((item) => item.tag === tag).length}`), a class, a default value, `throw`, `import(path)` and the value of a `switch`. A name that the expression declares itself, a label or a member is never taken for it.
- **Rows share the work of a `const`:** with `const ranked = rank(props.items)` that rows read, `rank` runs once per change of `items`, however many rows there are.
- **A `const` that holds a function** stays one function: with `const save = () => props.onSave(props.id)`, `onClick={save}` and `<Row onPick={save} />` pass that same function.
- **A function with a parameter**, or an `async` one, in an element is called as it is written: `<p>{(item = first) => label(item)}</p>` reads its own `item`. A function in parentheses or with a type compiles like one without them.
- **An element held in a `var`** (`var icon = <Icon />`, then `<p>{icon}</p>`) is mounted by both backends, like one held in a `const` or `let`.

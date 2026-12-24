---
'@pyreon/compiler': patch
'@pyreon/connector-document': patch
'@pyreon/core': patch
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': patch
---

A spread on an element behaves like the same props written by name, for every element. `<input {...props} />` updates when a prop changes, also when an attribute stands after the spread, when the element holds a component, `<Show>` or `<For>`, has a `key`, or stands inside another element. That holds on mount and on hydration. Before, those elements read the props once (#5405).

- **A call in a spread** (`<input {...getInputProps()} />`) is read again when a signal it read changes. Names that appear are added (except `children`), names that are gone are removed, on every element; an attribute written after the spread still wins. Only values that changed are written again, so typed text, a checked box or an open `<details>` stays when something else in the call changes. Elements that were live before lost it. If the call corrects what the user types, pass a function: `value: () => digits(text())`. Children that the call hands on (`mergeProps(props, { title: title() })`) stay in place. In an element that holds an `await` the call is made once, where it stands, as before; the getters of its object stay live.
- **An inline `ref` in a call runs again on every change.** `{...{ ref: (el) => el?.focus(), value: value() }}` returns a new function each time the call is read, so the old one receives `null` and the new one the element. Create the function outside the call to run it once.
- **Handlers.** A handler from a spread follows its source: when the getter or the call returns another function, the next event runs that one. A handler written by name is evaluated once, as before (`onClick={debounce(save)}`).
- **The last write of a name decides**, also for a live attribute before the spread, `style`, `ref` and handlers. A template no longer applies both.
- A `style` that changes from a string to an object replaces the string's declarations.
- A `<select>` with a spread takes an accessor passed on as its `value` (`value={props.value}`), as other elements do.
- `<Transition>` and `<TransitionGroup>` keep the `ref` of their child.
- **When an element with a spread is read has not changed.** In the browser, a child of a component is read when it is mounted if the spread is its last attribute, it has children and no `key`, and it holds no component next to other content: `<Show when={() => user()}><p title={user().name} {...user().attrs}>…</p></Show>` reads `user()` when it is shown. Every other one is read where the JSX stands, and on the server all of them. For a value that is there only when the content is shown, a function works on both sides: `{() => <p title={user().name} {...user().attrs}>…</p>}`.
- **The `key` of a child of a component is read when it is asked for, in the browser**: `<Show when={() => user()}><p key={user().id}>` does not read `user()` before it is shown. The server reads it where the JSX stands.

Compiled code calls three new runtime helpers, `_liveSpread`, `_customSpread` and `_lateNode` from `@pyreon/runtime-dom`. Update the `@pyreon/*` packages together.

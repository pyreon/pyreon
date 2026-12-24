---
'@pyreon/compiler': minor
'@pyreon/core': minor
'@pyreon/reactivity': patch
'@pyreon/runtime-dom': minor
'@pyreon/runtime-server': patch
---

**When a compiled element is built.** An element that you keep (in a `const`, a prop, an array, a condition, a row of `.map()`) is built where its JSX stands, as before. New is that it waits for its mount when it shows only what is known: fixed text, an element, a component, and signals that the same file makes with `signal()` from `@pyreon/reactivity` and reads by a bare call, like `<b>{count()}</b>`. An element with a `key` and a direct child of an element, a fragment or a component are built at the mount, as before. Part of #5433.

An element that waits

- **follows its signals after it was hidden and shown again,**
- **leaves nothing behind when it is never shown,** as a `fallback` for example,
- **is two elements when it is used in two places.**

An element that shows anything else (a variable, a property, a call, a `computed()`, an imported signal, `{() => …}`) works as in 0.59: it follows its signals until it is hidden. That goes for a variable next to a signal of the file too: `const el = <p>{count()} {unit}</p>`. Put such an element into the JSX instead of a `const`, or make it a function when it has to follow them longer: `const rows = () => items.map(…)`, `fallback={() => <p>{t('closed')}</p>}`.

Also fixed:

- **A counter keeps the value of its row.** `n++` in a keyed `.map()`, or in one whose rows are the content of a component, showed `3, 3, 3`. It is right when only the loop or the callback around the JSX changes the variable, or when it is an object or an array made in the component. When something else can change it too, like a function of the component that counts, the last value still shows: copy it in the row, `const at = n`, and read `{at}`. The server still shows the last value in a row that holds a component or is the only child of one; there the copy helps too. The browser still shows it too when the value stands in an inner element next to a component, `<p><Kid /><b>{n}</b></p>`: copy it in the row there as well.
- **An error in the content of a component reaches the `<ErrorBoundary>`.** In `<Card><p>{user.name}</p></Card>` without a `user` it was only logged, and the card stayed empty. The same goes while a page is hydrated: a part that throws or calls `notFound()` shows the fallback of its boundary, as on a fresh mount. Before, the server's content stayed, and what stood behind the part no longer followed its signals. When several parts of its content fail, the boundary takes all of those errors. Before, the second one was printed as if nobody handled it, or replaced the page around an inner boundary with the fallback of the outer one. Now the inner fallback shows and the rest of the page stays. An error in a row of a `<For>`, in a row that has a key or stands directly in a component, `<Card>{rows.map(…)}</Card>`, or in an element that also holds a component, `<p><Icon />{() => user().name}</p>`, still does not reach the boundary. It goes to `setErrorHandler()`, and without one it is reported on `window`.
- **A collapsed `<Button>` in a `fallback` or a variable** follows the theme after it was hidden, and leaves nothing behind when it is never shown.
- **`<Switch>` keeps a compiled element in its `<Match>` while the same branch stays picked**, as `<Show>` does. It was built again, and what the user had typed was lost.
- **A built-in method of a string, a number or an array that the file made** (`{trail.join('/')}`) is a plain value: each link of a breadcrumb shows its own path.
- **The compiler warns in more places when a value is read too late** (`variable-read-late`): for an object, an array, a `Map` and a `Set`, and for an expression in braces that becomes a function. It no longer warns about an element that is built where it stands, which is right. It also warns when a component changes something that its page read only once (`variable-read-once`).

Not fixed: with string templates the server can still show another value than the browser, as in 0.59. Hydration puts most of these right, so the text can change visibly at that moment.

- **An element that you keep and that holds a component** shows on the server what its variables are at the end: `const el = <p>{n}<Icon /></p>; n = 7` shows 7. A list that you empty or replace below the JSX loses its rows there, and after hydration too: `out.push(<ul>{group.map((x) => <Row x={x} />)}</ul>); group = []`. Work the value out in a `const` in front of the JSX.
- **One of several children of a component, and a child of a fragment,** is read on the server where the JSX stands. Below a provider it gets the default of the context, and `<Show when={user}>` with two children that read `user().name` fails on the server without a `user`. Put them into one element or into one function, `{() => <>…</>}`.
- **A `createUniqueId()` in the JSX** of such a child is counted in another order than in the browser. Make the id in the setup.
- **A signal of the file that is set below the JSX,** `const el = <p>{count()}</p>; count.set(2)`, shows its first value on the server.
- **An element that is built where it stands** and calls something with a variable that changes later, `const el = <p>{format(n)}</p>; n = 7`, shows the last value once the page is hydrated.

What can be different in your code:

- **A text that mixes a value with a signal, in an element with a `key` or a spread, can change when the page is hydrated.** In `<li key={k}>{n}. {x()}</li>` with a counter `n`, the server and the browser both showed the last number in every row. Now the browser shows the number of the row, and the server still shows the last one. Copy the value in the row, `const at = n`, and both are right. With `ssrTemplate: false` this goes for every element, also for `const el = <p>{n} {x()}</p>; n = 6`.
- **A text that a built-in method makes from a list or a string, in an element with a `key` or a spread, is read on the server where the JSX stands.** In `const l = [1, 2]; const el = <p key="a">{l.join('/')}</p>; l.push(3)` the server sent `1/2/3`. Now it sends `1/2`, and the page shows `1/2/3` once it is hydrated. With a spread both show `1/2`, unless the element is the content of a component or stands in a fragment: then it changes like the one with a `key`. Work the text out first, `const text = l.join('/')`.
- The `ref` of an element that waits, `const el = <p ref={r}>Total</p>`, is set when `el` is mounted, not when the line runs.
- A component inside an element that waits runs at the mount. The server and a reload did both before.
- `const el = <p>{rows()}</p>` with a signal of the same file whose list is changed in place below, `rows().splice(0)`, shows the changed list. Give the signal a new one, `rows.set([])`.
- A plain part next to a signal in one text, `const el = <p>{state.count} {x()}</p>`, was read again whenever the signal changed. `{state.count}` alone never was. In an element whose values are read where the JSX stands it keeps that value now. Write `{() => state.count}` to follow it.
- Libraries compiled with 0.59 have to be built again: the compiler no longer uses the helper `_lc`, and `@pyreon/core` no longer exports it.

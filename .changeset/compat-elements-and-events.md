---
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
'@pyreon/runtime-dom': minor
'@pyreon/runtime-server': patch
'@pyreon/core': minor
'@pyreon/cli': patch
---

Elements and events of a React or Preact app are React's, so component libraries that merge props work.

- An element keeps its props as written. `child.props.className` and `cloneElement` find `className`, `htmlFor`, `onChange` and `children`. Before, they were renamed when the element was made, and a parent that merged its class or handler with its child's lost one of them.
- `@pyreon/react-compat`: a handler gets React's event, with `nativeEvent`, `persist()`, `isDefaultPrevented()`, `isPropagationStopped()` and React's `type`. The types `SyntheticEvent`, `ChangeEvent`, `MouseEvent`, `KeyboardEvent` and the others are exported, and JSX handlers are typed with them.
- `onClickCapture` and the other capture handlers run on the way down. `onFocus` and `onBlur` bubble. `onDoubleClick` works.
- SVG attributes have their names in React (`strokeWidth`, `xlinkHref`). `data-x={true}` writes `"true"`. `autoFocus` works in something that opens later. `<select defaultValue>` chooses its option, and `<select multiple>` takes a list.
- `@pyreon/react-compat`: a text field or a `<select>` with a `value` goes back to it when `onChange` does not take the change.
- A number field with the value 1 keeps the text `1.0` while it is typed. A form that is reset shows the last value of its fields. An error in a handler no longer stops the handlers further up.
- `useState<T>()` needs no start value in the types either.

What to check when you update:

- React: the event is no longer the browser's own object. Use `e.nativeEvent` for `instanceof` checks and for fields you added yourself.
- Code that read `element.props.class`, `.for` or `.onInput` because the layer had renamed them reads `className`, `htmlFor` and `onChange`.
- `mapCompatDomProps` of `@pyreon/core/compat` is gone. Nothing replaces it.

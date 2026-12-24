---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/react-compat': minor
'@pyreon/preact-compat': minor
---

Types: the React and the Preact layer follow the types of React and Preact for components, props, refs, hooks and events. At run time only one warning in development goes away in the two layers.

- A handler that names its event fits where React's and Preact's own types take it: `(e: MouseEvent<HTMLDivElement>) => …` on a `<div>`. One for another element or another event does not.
- `forwardRef<HTMLButtonElement, Props>`, `memo` with props that are an `interface`, `lazy` of a class, `createElement` with a tag in a variable, and a dependency list that is `readonly`.
- `HTMLAttributes`, `ButtonHTMLAttributes` and the types like them have the attributes of the element. `ComponentProps`, `ComponentPropsWithoutRef`, `ComponentType`, `ElementType`, `ComponentRef`, `ErrorInfo`, `Reducer`, `Key` and more are exported, `ReactElement<Props>` knows its props, and `Context<T>` is what `createContext()` returns.
- `@pyreon/react-compat`: `e.target` of a focus event is the element, `e.dataTransfer` and `e.clipboardData` are never `null`, `InputEvent`, `SubmitEvent`, `ToggleEvent` and `CompositionEvent` are there, and every event has the type of its handler, such as `ChangeEventHandler`.
- `@pyreon/preact-compat` exports `ComponentChildren`, `ComponentProps`, `FunctionalComponent`, `HTMLAttributes`, `RenderableProps`, `VNode`, `JSX`, `TargetedEvent` and the types of the handlers. `@pyreon/preact-compat/compat` exports React's names for them.
- The names that libraries use in their own types are there too. A name that is missing makes such a type `any` without an error. React: `Provider`, `Consumer`, `MemoExoticComponent`, `NamedExoticComponent`, `LazyExoticComponent`, `ForwardRefRenderFunction`, `SuspenseProps`, `LegacyRef`, `AriaAttributes`, `DOMAttributes`, `BaseSyntheticEvent`, `ReducerState` and more, and the attributes of every element, such as `ScriptHTMLAttributes`. Preact: `Provider`, `Consumer`, `AnyComponent`, `CSSProperties`, `AriaAttributes`, `ClassAttributes`, the types of `preact/hooks`, and the names that Preact 10 has under `JSX`, such as `JSX.HTMLAttributes` and `JSX.TargetedEvent`.
- `MouseEvent<HTMLButtonElement, MouseEvent>`, `FocusEvent`, `ChangeEvent` and `UIEvent` take their second type, `Component<Props, State, Snapshot>` its third, and `ComponentClass` and `ElementType` a second one, as in React.
- `<Suspense>` may leave out its `fallback`, as in React and Preact.
- `@pyreon/core`: JSX knows the events of `<video>` and `<audio>` such as `onEnded` and `onTimeUpdate`, those of an input method such as `onCompositionEnd`, and `onScrollEnd`, `onBeforeToggle`, `onAuxClick`, `onDrag`, `onTouchCancel`, `onGotPointerCapture`, `onLostPointerCapture`, `onTransitionStart`, `onTransitionRun` and `onTransitionCancel`. A `<textarea>` takes `wrap="off"`.
- `@pyreon/core`: a `<select>`, a `<textarea>` and a `<button>` take a number as their `value`. `onError` of an element gets its event, so `event.currentTarget.src = '/fallback.png'` needs no check, and `onToggle` knows `newState`.
- `@pyreon/core`: a style takes the names with a prefix, such as `WebkitLineClamp`, `WebkitFontSmoothing` and `MozOsxFontSmoothing`. `webkitLineClamp` and the others in lower case are an error now: they had no effect.

Some things that React's types take are refused, because the layers do not do them: a function as the `action` of a form (use `onSubmit`), `suppressHydrationWarning`, and an iterable that is no array as a child (write `[...names]`). `AllHTMLAttributes` is not there: use the type of the element, such as `InputHTMLAttributes`.

**What no longer compiles**

`HTMLAttributes` and the types like it took any name. Now a name that is no attribute is an error. Declare it in the props of your component:

```tsx
interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: 'plain' | 'loud'
}
```

The same holds for `ComponentProps<'button'>`.

`forwardRef` with one type took the props. As in React the first type is what the ref holds, and the props come second: `forwardRef<HTMLInputElement, Props>(…)`. `FC` and `ComponentType` without a type have no props of their own: write `FC<{ title: string }>`.

In the React layer `cloneElement` adds only props that the element is known to have: write `child: ReactElement<{ className?: string }>`. Preact takes any.

Set `"jsxImportSource": "@pyreon/react-compat"` (or `preact-compat`) in `tsconfig.json`. Without it JSX has Pyreon's own types. An app that keeps its imports of `react` or `preact` also needs `src/compat.d.ts`, which declares them: see "TypeScript" on the page of the layer.

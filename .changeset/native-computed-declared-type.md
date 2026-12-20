---
'@pyreon/native-compiler': patch
'@pyreon/query': patch
'@pyreon/rx': patch
---

On iOS, a `computed` is no longer silently typed `Any`. `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any`, `pyreon-native check` reported nothing, and Xcode then failed wherever the value was used as an array (`.count`, `ForEach`).

- The declared type (`computed<T>(…)`, or the arrow's return annotation `computed((): T => …)`) is now used where the compiler cannot infer the body (`[]`, an untyped read). On Android it becomes `derivedStateOf<T>`, so a bare `listOf()` body compiles too. A body the compiler types completely keeps its inferred type.
- A read of a `useQuery<T>` result is typed: `q.data()` is `T | undefined`, `q.isPending()` / `q.isFetching()` are booleans, so a computed over a query infers without a declaration.
- `rx.map(xs, f)` is typed as `xs.map(f)` is, and `rx.unique` / `rx.compact` / `rx.flatten` keep, unwrap or flatten the element type, so those computeds are no longer `[Any]`.
- A computed whose Swift type still contains `Any` is now reported by `check` and `build`, naming the computed and the fix.

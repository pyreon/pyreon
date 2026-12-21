---
'@pyreon/native-compiler': minor
'@pyreon/query': patch
'@pyreon/rx': patch
'@pyreon/validation': patch
'@pyreon/toast': patch
---

On iOS, a `computed` is no longer silently typed `Any`. `computed<Item[]>(() => q.data()?.items ?? [])` emitted `private var items: Any`, `pyreon-native check` reported nothing, and Xcode then failed wherever the value was used as an array (`.count`, `ForEach`).

- The declared type (`computed<T>(…)`, or the arrow's return annotation `computed((): T => …)`) now fills what the compiler cannot infer, where the value takes its type from context (`[]`, a literal, a nil). On Android it becomes `derivedStateOf<T>`, so a bare `listOf()` body compiles too. Every part the compiler does infer keeps its inferred type. A value the compiler cannot type for another reason (a plugin's read such as `flow.nodes()`, an untyped helper or signal) has a native type of its own, so a declaration is not used for it: `computed<N[]>(() => flow.nodes())` builds as it did before, instead of declaring a type the value is not.
- A read of a `useQuery<T>` result is typed: `q.data()` is `T | undefined`, `q.isPending()` / `q.isFetching()` are booleans, so a computed over a query infers without a declaration.
- `rx.map(xs, f)` is typed as `xs.map(f)` is, and `rx.unique` / `rx.compact` / `rx.flatten` keep, unwrap or flatten the element type, so those computeds are no longer `[Any]`.
- `.length` is typed as a number whatever its receiver, so `computed(() => flow.nodes().length)` is an `Int`, not `Any`.
- A computed whose Swift type still contains `Any` is now reported by `check` and `build`, naming the computed and a fix that works for it (it does not suggest declaring a type where the declaration would not be used).
- A `@pyreon/validate` (or `@pyreon/validation` adapter) result is typed through its schema: `const r = Pet.parse(x); return r.ok ? r.value.owner.city : '-'` (and `safeParse`) types the computed `String` (an `s.number()` field `Double`, `.int()` an integer), so correct code draws no warning.
- The value of `toast('…')` is the toast's id, a `String`, as on the web.
- Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `ModuleItemTyping.structs(item)` declares the native types an item emits, with their field types, so a value of one is typed through its fields.

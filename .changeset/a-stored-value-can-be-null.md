---
'@pyreon/storage': patch
'@pyreon/native-compiler': patch
---

On iOS a stored text, number, boolean or string union can be `null`

```tsx
const user = useStorage<string | null>('user', null)
const draft = useStorage<string | null>('draft', 'Dear …')
```

- Both lines build on iOS now. Before, the Swift code for them did not build.
- The web, iOS and Android follow the same rule. With nothing stored, the value is the default. A stored `null` is `null`, also after a restart, and not the default.
- A stored text, whole number, boolean or string union keeps its value when an update of your app adds `null` to the type.
- On iOS such a value is a `@PyreonNullableStorage`, a new property wrapper in `PyreonStorage.swift`. You can use it in your own SwiftUI code too.

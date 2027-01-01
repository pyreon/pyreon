---
"@pyreon/native-compiler": patch
---

On iOS, a list of string-union values reads as its words in a text, as on the web and on Android.

```tsx
type Mode = 'list-view' | 'grid'
const modes = signal<Mode[]>(['list-view'])

<Text>{`modes: ${modes()}`}</Text> // iOS did not compile; with `(Mode | undefined)[]` it showed `listView`
```

Upgrade: none

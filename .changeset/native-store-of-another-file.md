---
"@pyreon/native-compiler": patch
---

On iOS and Android, a component knows the types of a store that it imports from another file. With `signal<Mode>('light')` in the store, `view.store.mode.set('dark')` and `view.store.mode() === 'dark'` work with a value of that union, and an object that is set is the declared one. The component needs no import of these types.

Upgrade: none

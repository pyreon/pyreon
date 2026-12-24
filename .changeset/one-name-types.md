---
'@pyreon/ui-core': minor
'@pyreon/charts': minor
'@pyreon/atlas': minor
'@pyreon/code': minor
'@pyreon/rich-text': minor
'@pyreon/primitives': minor
'@pyreon/validate': minor
'@pyreon/rx': minor
'@pyreon/form': minor
'@pyreon/document': minor
'@pyreon/meta': minor
'@pyreon/testing': patch
'@pyreon/compiler': patch
'@pyreon/mcp': patch
'@pyreon/server': patch
---

One name per concept: a type has one name and one package

`ThemeMode` and `ChartThemeMode` are `ColorMode`, `ThemeModeInput` is `ColorModeInput` (both from `@pyreon/core`). `SignalLike` is `Signal`, `ValueOrSignal` is `MaybeAccessor`, and `ReactiveSource`, `ReadableSignal` and form's `Accessor` are `ReadonlySignal` (all from `@pyreon/reactivity`). `TableColumn` of `@pyreon/document` is `DocTableColumn`.

The `signal` option of the code and rich text editors still accepts an object with only `()` and `set`.

The codemod `one-name-per-concept` moves the imports.

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept

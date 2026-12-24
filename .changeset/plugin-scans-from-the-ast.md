---
'@pyreon/vite-plugin': patch
'@pyreon/cli': patch
---

A primitive used without an import (`<Text>`, `<Stack>`, `<For>`, …) gets its import whatever the text around it looks like. A URL or an apostrophe in JSX text, as in `<div>See https://pyreon.dev <Text>docs</Text></div>`, hid the tags behind it, and the built page ended in "Text is not defined". `<For<Row> …>` with a type argument is found as well.

A parameter, a loop variable, an enum or a second name in one `const` that is called like a primitive keeps its meaning; the import used to be added next to it. A name declared inside one function no longer hides the primitive from the rest of the file.

A commented-out `export const count = signal(0)`, or one in a template literal, no longer counts as an exported signal. Modules that import a plain function `count` pass it on instead of calling it.

Dev server: a signal with a type argument, `signal<User | null>(null)`, shows its name in devtools.

A module that does not parse is left as it is, and the build reports its syntax error. `@pyreon/vite-plugin/internal` no longer exports `_collectImportedNames`, `_maskComments`, `_maskCommentsAndStrings`, `_maskStringsAndComments` and `plainMarkerLocalNames`; the `internal-exports-subpath` codemod does not list the first four any more.

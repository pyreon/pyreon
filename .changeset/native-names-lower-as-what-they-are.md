---
"@pyreon/native-compiler": minor
"@pyreon/native-cli": patch
"@pyreon/elements": patch
"@pyreon/flow": patch
"@pyreon/ui-core": patch
"@pyreon/vite-plugin": patch
---

An element, and a function of a Pyreon package, lowers for iOS and Android as what its name stands for, however a file names it:

- `import { Container as Grid } from '@pyreon/coolgrid'`, `import * as P from '@pyreon/primitives'` with `<P.Stack>`, and `const Row = Stack`
- `signal`, `computed`, `effect` and `batch` from `@pyreon/store`, and every other export that one Pyreon package takes from another
- the same through a file of the app: `export const Row = Stack` in `./ui`
- `attrs({ component: P.Stack })`, and a base imported under another name because the component has the name of the element (`const Stack = attrs({ component: Base })`)

Warnings and errors have the names of the file: `<Grid …>` and `cell(…)`, not `<Stack …>` and `signal(…)`.

An element from another package that has the name of a built-in one (`import { Text } from '@acme/kit'`), and a component of another file that a constant gives another name, stop the build with the name and what to write. On Android, a built-in element under another name (`import { Text as Label }`) beside a component of the app that has its name stops too. So does an element that is neither imported nor declared: a native build does not read `jsxAutoImport.mappings` of the Vite config.

Upgrade: manual — for authors of plugins of the native compiler. An element is claimed by the package and the export it stands for, so remove `ElementLowering.aliasable` and `ElementClaimGuard`. `namedTag` reads `P.Stack` too.

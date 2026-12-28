---
"@pyreon/native-compiler": minor
"@pyreon/native-cli": patch
"@pyreon/elements": patch
"@pyreon/flow": patch
"@pyreon/ui-core": patch
---

An element, and a function of a Pyreon package, lowers for iOS and Android as what its name stands for, however a file names it:

- `import { Container as Grid } from '@pyreon/coolgrid'`, `import * as P from '@pyreon/primitives'` with `<P.Stack>`, and `const Row = Stack`
- `signal`, `computed`, `effect` and `batch` from `@pyreon/store`, and every other export that one Pyreon package takes from another
- the same through a file of the app: `export const Row = Stack` in `./ui`
- `attrs({ component: P.Stack })`, and a base imported under another name because the component has the name of the element (`const Stack = attrs({ component: Base })`)

An element from another package that has the name of a built-in one (`import { Text } from '@acme/kit'`), and a component of another file that a constant gives another name, stop the build with the name and what to write.

For plugins of the native compiler: an element is claimed by the package and the export it stands for, so `ElementLowering.aliasable` and `ElementClaimGuard` are gone. `namedTag` reads `P.Stack` too.

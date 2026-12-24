---
'@pyreon/ui-core': minor
'@pyreon/meta': minor
'@pyreon/compiler': minor
'@pyreon/vite-plugin': minor
'@pyreon/cli': minor
'@pyreon/core': patch
---

- **Breaking:** `useMode()` is removed from `@pyreon/ui-core` and `@pyreon/meta`: use `useColorMode()` from `@pyreon/core`, which returns an accessor, so get it in setup and call it where you need the mode; `pyreon upgrade` rewrites the calls directly in a component's body, its JSX or its `effect` and `onMount`, and lists every other use of it, and each `export *` of the two packages, for you to change by hand (codemod `ui-core-use-color-mode`). Without a provider the mode now follows the page and the system, where `useMode()` always said `'light'`, so on a dark system the first render in the browser can differ from the server's HTML (#5425, #5474).
- `PyreonUI` without a `mode` takes the mode of a `ColorModeProvider` above it, not only of another `PyreonUI`.
- `useColorMode()` warns once in development when it is called while no component is active.
- **Breaking:** the vite plugin's `collapse.mode` is gone, and the plugin warns when a config still has it; the compiler's `collapseRocketstyle.mode` is replaced by `modeContext`, the context to read the mode from. A collapsed component reads the same mode as the component itself, now also below rocketstyle's own `Provider`.
- `pyreon upgrade` lists code that a codemod found and did not change, with file, line and what to write, and prints a note when a result changes.
- `pyreon upgrade` does not write a file whose result would not parse, and lists it. The codemod `zero-remove-vite-option` no longer comments out what stands behind the `vite` option on the same line, which broke a config on one line.
- `pyreon upgrade` runs its codemods on `src/lib/` too. It skipped every folder with the name `lib` or `dist`; now it skips `lib`, `dist` and `build` only beside a `package.json` or a `src` folder, where they are build output.
- The compiler refuses a `collapseRocketstyle` without a complete `modeContext`, with a message that says what is missing.

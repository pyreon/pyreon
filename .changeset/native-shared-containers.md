---
'@pyreon/i18n': minor
'@pyreon/machine': minor
'@pyreon/native-compiler': minor
'@pyreon/native-cli': patch
---

On iOS and Android `createI18n` and `createMachine` can be called at the top level of a `.tsx` file, as on the web. The result is one object for the whole app: a language switch updates every component that shows a text. A file can export the object, a part of it (`export const { t, locale } = createI18n(…)`) or a default export.

- The config can be made of constants, also imported ones: `messages: { en, cs }` with a `.json` file for each language.
- An import of a `.json` file is a constant in native code: `import prices from './prices.json'`.
- `export const { currency, taxRate } = settings` declares its names. Before, native code left them out and said nothing.

Upgrade: a native build now stops, and names the cause, where it used to write code that does not compile: a message `loader`, a config that is only known when the app runs, and a read of a member that only the web has (`i18n.n`, `machine.isFinal`).

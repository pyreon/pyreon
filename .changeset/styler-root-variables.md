---
'@pyreon/styler': minor
'@pyreon/ui-core': patch
'@pyreon/zero': patch
---

With `init({ cssVariables: true })` the variables of the theme are on the page once and in front of every other rule, on a page that only the client renders, on a page from the server and after hydration.

- **A global style can change a theme variable on every page**, for example `:root { --px-color-primary: … }` in a `createGlobalStyle`. On a server page it won until hydration, and in the browser the theme won.
- **After a change of the theme** no variable of the old theme stays, also when the page came from the server.
- **The variables follow the theme on every page.** They were written only when a component read the theme. A page whose components are all plain `styled` kept the old ones after a change, and a page that only names variables in its CSS had none.

**Check your code** if a global style sets a `--px-*` variable of the theme at `:root`. On a page that only the client renders it had no effect, and now it does. To let the theme decide, remove it from the global style and put the value into the theme.

`sheet.getStyleTag()` writes the variables in a tag of their own, `<style data-pyreon-vars>`, in front of `<style data-pyreon-styler>`. A page that the browser hydrates needs these tags: with the text of `sheet.getStyles()` in a hand-written `<style data-pyreon-styler>`, a change of the theme leaves the variables as they are.

With `ssg: { cssMode: 'asset' }` the variables are in a file of their own, one for each theme, linked in front of the CSS file. The page has no inline `<style>` from the styler, as before.

`@pyreon/zero` finds the installed `@pyreon/*` packages also when Vite's `root` is a subfolder of the project.

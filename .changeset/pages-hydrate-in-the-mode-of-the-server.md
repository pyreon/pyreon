---
"@pyreon/core": minor
"@pyreon/ui-core": minor
"@pyreon/server": minor
"@pyreon/zero": minor
"@pyreon/cli": patch
---

A page hydrates in the colour mode the server used. `useColorMode()`, `<PyreonUI mode="system">` and zero's `resolvedColorMode()` give the server's mode while the page hydrates and the mode of the browser before the next paint, so on a dark system the first render agrees with the HTML: elements stay, with their focus and what was typed in them. The same holds for a part that hydrates later, for example an island. On a system with the mode of the server nothing runs twice, and a page that is only mounted in the browser has the mode of the browser from the start.

On a server the whole framework follows zero's theme of the request: with `setColorMode('dark')` or `setSSRColorModeDefault('dark')`, `useColorMode()` and `<PyreonUI mode="system">` render dark too. A page that is not light says so with `<meta name="pyreon-color-mode" content="dark">` in its head. There is no new script, so a content security policy needs no change.

Upgrade: manual, where the mode is read once in the body of a component, and in a zero app that shows `resolvedColorMode()` without `initColorMode()`. A read in the body has the mode of the browser, as before, and can differ from the HTML of the server. This holds for `mode()` itself and not for a `computed` over it: such a value has the server's mode until the page has hydrated. Read the mode where it can follow:

```tsx
const mode = useColorMode()

// once, when the component is created
const icon = mode() === 'dark' ? 'moon' : 'sun'

// follows
const icon = () => (mode() === 'dark' ? 'moon' : 'sun')
```

In a zero app `resolvedColorMode()` follows the system without `initColorMode()` or a `<ColorModeToggle>` too; it was `light` there. An app without dark styles calls `colorMode.set('light')` when it starts.

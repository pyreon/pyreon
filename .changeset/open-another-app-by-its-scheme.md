---
'@pyreon/hooks': minor
'@pyreon/native-compiler': minor
'@pyreon/primitives': patch
'@pyreon/mcp': patch
---

`openUrl` can open another app through its own scheme

`useLinking().openUrl` opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs. One call can now name more schemes:

```ts
const { openUrl } = useLinking()

openUrl('myapp://orders/42', { schemes: ['myapp'] })
```

- The names count for that call only. Write them without the colon; upper and lower case do not matter.
- The web, iOS and Android give the same result.
- `javascript:`, `data:`, `file:`, `content:` and `intent:` URLs are never opened, even when a call names them.
- The type of the options is exported as `PyreonOpenUrlOptions`.

**Native compiler**

- A plugin can declare a method parameter that a call may leave out: `optional: true` in `methodParams`.
- `useLinking().openUrl(url)` in one expression is now a compile error that says what to write. Before, it gave code that did not build. Keep `const linking = useLinking()` in the component and call `linking.openUrl(url)`. The hint for `<Link external>` now says so too.
